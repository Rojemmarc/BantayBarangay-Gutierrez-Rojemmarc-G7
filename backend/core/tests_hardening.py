"""Project Development 3 (PD3) hardening tests for BantayBarangay core & standard features."""
import io
import smtplib
import tempfile
from pathlib import Path
from unittest.mock import patch

from django.conf import settings
from django.core.cache import cache
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db.models import ProtectedError
from django.template.loader import render_to_string
from django.test import Client, TestCase, override_settings
from PIL import Image

from core.models import Barangay, Category, Department, Report, ReportPhoto, StatusHistory, User

TMP = tempfile.mkdtemp()


def make_test_png(name='evidence.png'):
    buf = io.BytesIO()
    Image.new('RGB', (24, 24), (30, 58, 95)).save(buf, format='PNG')
    return SimpleUploadedFile(name, buf.getvalue(), content_type='image/png')


@override_settings(
    MEDIA_ROOT=TMP,
    SESSION_COOKIE_SECURE=False,
    CSRF_COOKIE_SECURE=False,
    SECURE_SSL_REDIRECT=False,
    CACHES={'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache'}},
)
class CoreFeatureHardeningTests(TestCase):
    def setUp(self):
        cache.clear()
        self.brgy_a = Barangay.objects.create(name='Hardening A', city_municipality='Cebu City', province='Cebu')
        self.brgy_b = Barangay.objects.create(name='Hardening B', city_municipality='Cebu City', province='Cebu')
        for name in ['Infrastructure', 'Safety', 'Sanitation', 'Flooding', 'Noise', 'Emergency']:
            Category.objects.get_or_create(name=name, defaults={'is_emergency': name == 'Emergency'})
        self.cat_flood = Category.objects.get(name='Flooding')
        self.dept_a = Department.objects.create(barangay=self.brgy_a, name='Maintenance')
        pw = 'Str0ng#Pass2026'
        self.res_a = User.objects.create_user('res_a@test.ph', pw, full_name='Resident Alpha', barangay=self.brgy_a, role='Resident')
        self.res_b = User.objects.create_user('res_b@test.ph', pw, full_name='Resident Beta', barangay=self.brgy_a, role='Resident')
        self.vol_a = User.objects.create_user('vol_a@test.ph', pw, full_name='Volunteer Alpha', barangay=self.brgy_a, role='Volunteer')
        self.off_a = User.objects.create_user('off_a@test.ph', pw, full_name='Official Alpha', barangay=self.brgy_a, role='Official')
        self.off_b = User.objects.create_user('off_b@test.ph', pw, full_name='Official Beta', barangay=self.brgy_b, role='Official')
        self.staff_a = User.objects.create_user('staff_a@test.ph', pw, full_name='Staff Alpha', barangay=self.brgy_a, role='Staff')
        self.lgu = User.objects.create_user('lgu@test.ph', pw, full_name='LGU Analyst', barangay=self.brgy_a, role='LGU')

    def create_report(self, user=None, **overrides):
        if user is not None:
            self.client.force_login(user)
        payload = {
            'category': self.cat_flood.pk,
            'title': 'Blocked canal near market',
            'description': 'Heavy rainwater is pooling along the main barangay road and blocking pedestrians.',
            'latitude': '10.302500',
            'longitude': '123.867100',
            'location_note': 'Front of Tisa Market',
            'photos': make_test_png(),
        }
        payload.update(overrides)
        return self.client.post('/app/new/', payload)

    def test_create_report_valid_input_saves_and_redirects(self):
        resp = self.create_report(self.res_a)
        self.assertEqual(resp.status_code, 302)
        report = Report.objects.get(reporter=self.res_a)
        self.assertEqual(report.title, 'Blocked canal near market')
        self.assertEqual(report.status, 'Pending')
        self.assertEqual(report.photos.count(), 1)
        self.assertEqual(StatusHistory.objects.filter(report=report, new_status='Pending').count(), 1)
        self.assertEqual(resp.url, f'/reports/{report.pk}/')

    def test_create_report_invalid_input_rejected(self):
        self.client.force_login(self.res_a)
        fake_image = SimpleUploadedFile('evil.jpg', b'not-a-real-image', content_type='image/jpeg')
        resp = self.client.post(
            '/app/new/',
            {
                'category': self.cat_flood.pk,
                'title': 'Hi',
                'description': 'Too short',
                'latitude': '95.000000',
                'longitude': '200.000000',
                'photos': fake_image,
            },
        )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(Report.objects.count(), 0)
        self.assertContains(resp, 'Title must be at least 3 characters.')
        self.assertContains(resp, 'Description must be at least 20 characters.')
        self.assertContains(resp, 'Latitude must be between -90 and 90.')
        self.assertContains(resp, 'Longitude must be between -180 and 180.')
        self.assertContains(resp, 'valid JPG or PNG')

    def test_core_feature_views_require_login(self):
        self.create_report(self.res_a)
        report = Report.objects.get()
        photo = report.photos.first()
        self.client.logout()

        protected_urls = [
            '/app/',
            '/app/new/',
            '/app/alerts/',
            '/official/',
            '/official/export.csv',
            '/lgu/',
            '/lgu/export.csv',
            '/bulletin/',
            '/profile/',
            '/profile/password/',
            f'/reports/{report.pk}/',
            f'/reports/{report.pk}/edit/',
            f'/photos/{photo.pk}/',
        ]
        for url in protected_urls:
            resp = self.client.get(url)
            self.assertEqual(resp.status_code, 302, f'{url} should redirect anonymous users')
            self.assertTrue(resp.url.startswith('/login/'), f'{url} did not redirect to /login/')

    def test_resident_cannot_view_edit_or_delete_other_users_report(self):
        self.create_report(self.res_a)
        report = Report.objects.get()
        photo = report.photos.first()

        self.client.force_login(self.res_b)
        self.assertEqual(self.client.get(f'/reports/{report.pk}/').status_code, 404)
        self.assertEqual(self.client.get(f'/photos/{photo.pk}/').status_code, 404)
        self.assertEqual(self.client.get(f'/reports/{report.pk}/edit/').status_code, 403)
        self.assertEqual(
            self.client.post(
                f'/reports/{report.pk}/edit/',
                {
                    'category': self.cat_flood.pk,
                    'title': 'Tampered title',
                    'description': 'Attempting to overwrite another resident report record.',
                    'latitude': '10.302500',
                    'longitude': '123.867100',
                },
            ).status_code,
            403,
        )
        self.assertEqual(self.client.post(f'/reports/{report.pk}/delete/').status_code, 403)
        self.assertTrue(Report.objects.filter(pk=report.pk).exists())

    def test_role_checks_enforced_on_views_and_staff_cannot_reject(self):
        self.create_report(self.res_a)
        report = Report.objects.get()

        # Official cannot create resident report
        self.client.force_login(self.off_a)
        self.assertEqual(self.client.get('/app/new/').status_code, 403)

        # Official assigns report to Staff Alpha
        self.client.post(
            f'/reports/{report.pk}/transition/',
            {'status': 'Assigned', 'department': self.dept_a.pk, 'assigned_to': self.staff_a.pk},
        )
        report.refresh_from_db()
        self.assertEqual(report.status, 'Assigned')

        # Staff cannot reject or reassign an Assigned report (server-side role check)
        self.client.force_login(self.staff_a)
        detail = self.client.get(f'/reports/{report.pk}/')
        self.assertEqual(detail.status_code, 200)
        self.assertNotContains(detail, 'Mark Rejected')
        self.assertEqual(
            self.client.post(
                f'/reports/{report.pk}/transition/',
                {'status': 'Rejected', 'comment': 'Staff should not reject reports'},
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.post(
                f'/api/reports/{report.pk}/transition/',
                {'status': 'Rejected', 'comment': 'Staff API reject attempt'},
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.post(
                f'/reports/{report.pk}/reassign/',
                {'department': self.dept_a.pk, 'assigned_to': self.staff_a.pk},
            ).status_code,
            403,
        )

        # LGU cannot access individual reports, photos, or personal notifications
        self.client.force_login(self.lgu)
        self.assertEqual(self.client.get(f'/reports/{report.pk}/').status_code, 403)
        self.assertEqual(self.client.get('/api/notifications/').status_code, 403)

    def test_data_changing_actions_require_post_and_csrf(self):
        self.create_report(self.res_a)
        report = Report.objects.get()

        # GET must never execute delete/update/logout actions
        self.client.force_login(self.res_a)
        self.assertEqual(self.client.get(f'/reports/{report.pk}/delete/').status_code, 405)
        self.assertEqual(self.client.get('/logout/').status_code, 405)

        self.client.force_login(self.off_a)
        self.assertEqual(self.client.get(f'/reports/{report.pk}/transition/').status_code, 405)
        self.assertEqual(self.client.get(f'/reports/{report.pk}/reassign/').status_code, 405)
        self.assertEqual(self.client.get(f'/reports/{report.pk}/comment/').status_code, 405)
        self.assertEqual(self.client.get(f'/reports/{report.pk}/rate/').status_code, 405)

        # POST without CSRF token must be rejected with 403
        csrf_client = Client(enforce_csrf_checks=True)
        csrf_client.force_login(self.res_a)
        self.assertEqual(csrf_client.post(f'/reports/{report.pk}/delete/').status_code, 403)
        self.assertTrue(Report.objects.filter(pk=report.pk).exists())

    def test_map_json_script_prevents_stored_xss_without_safe(self):
        xss_title = '</script><script>alert("xss")</script>'
        self.create_report(self.res_a, title=xss_title)

        self.client.force_login(self.off_a)
        resp = self.client.get('/official/')
        self.assertEqual(resp.status_code, 200)
        self.assertNotContains(resp, '</script><script>alert')
        self.assertContains(resp, 'id="mapPointsData"')
        self.assertContains(resp, '\\u003C/script\\u003E')

    @override_settings(DEBUG=False, ALLOWED_HOSTS=['testserver', 'localhost', '127.0.0.1'])
    def test_invalid_urls_and_ids_return_custom_404_not_500(self):
        self.client.force_login(self.res_a)
        not_found = self.client.get('/this-route-does-not-exist/')
        self.assertEqual(not_found.status_code, 404)
        self.assertContains(not_found, 'Page not found', status_code=404)
        self.assertNotContains(not_found, 'Traceback', status_code=404)

        self.assertEqual(self.client.get('/reports/999999/').status_code, 404)
        self.assertEqual(self.client.get('/reports/not-an-id/').status_code, 404)
        self.assertEqual(self.client.get('/api/reports/not-an-id/').status_code, 404)

        # Non-numeric department ID in API transition returns 400 instead of 500
        self.create_report(self.res_a)
        report = Report.objects.get()
        self.client.force_login(self.off_a)
        bad_dept = self.client.post(
            f'/api/reports/{report.pk}/transition/',
            {'status': 'Assigned', 'department': 'invalid-id', 'assigned_to': self.staff_a.pk},
        )
        self.assertEqual(bad_dept.status_code, 400)

    def test_custom_500_template_renders_cleanly_without_debug_info(self):
        html = render_to_string('500.html')
        self.assertIn('500', html)
        self.assertIn('Something went wrong', html)
        self.assertNotIn('Traceback', html)

    def test_model_validators_and_on_delete_constraints(self):
        bad_report = Report(
            reporter=self.res_a,
            barangay=self.brgy_a,
            category=self.cat_flood,
            title='ab',
            description='short',
            latitude=120,
            longitude=-200,
            quality_rating=9,
        )
        with self.assertRaises(DjangoValidationError) as ctx:
            bad_report.full_clean()
        for field in ('title', 'description', 'latitude', 'longitude', 'quality_rating'):
            self.assertIn(field, ctx.exception.message_dict)

        report = Report.objects.create(
            reporter=self.res_a,
            barangay=self.brgy_a,
            category=self.cat_flood,
            department=self.dept_a,
            title='Valid report title',
            description='Detailed valid report description exceeding twenty characters.',
            latitude=10.3,
            longitude=123.8,
        )
        # PROTECT prevents deleting referenced Category or Barangay
        with self.assertRaises(ProtectedError):
            self.cat_flood.delete()
        with self.assertRaises(ProtectedError):
            self.brgy_a.delete()

        # SET_NULL preserves Report when Department is deleted
        self.dept_a.delete()
        report.refresh_from_db()
        self.assertIsNone(report.department)

    def test_business_rules_daily_limit_and_status_lifecycle(self):
        self.client.force_login(self.res_a)
        for idx in range(5):
            r = self.create_report(title=f'Daily report #{idx + 1}')
            self.assertEqual(r.status_code, 302)
        sixth = self.create_report(title='Daily report #6')
        self.assertEqual(sixth.status_code, 200)
        self.assertContains(sixth, 'Daily limit reached: 5 reports per day.')

        report = Report.objects.filter(reporter=self.res_a).first()
        self.client.force_login(self.off_a)
        skip = self.client.post(
            f'/reports/{report.pk}/transition/',
            {'status': 'Resolved', 'comment': 'Trying to skip straight to resolved'},
            follow=True,
        )
        self.assertContains(skip, 'Cannot change Pending to Resolved.')
        report.refresh_from_db()
        self.assertEqual(report.status, 'Pending')

    def test_delete_confirmation_and_redirect_after_post(self):
        self.create_report(self.res_a)
        report = Report.objects.get()
        detail = self.client.get(f'/reports/{report.pk}/')
        self.assertContains(detail, 'data-confirm="Delete this report? This cannot be undone."')

        deleted = self.client.post(f'/reports/{report.pk}/delete/')
        self.assertEqual(deleted.status_code, 302)
        self.assertEqual(deleted.url, '/app/')

        # Forgot password uses Post/Redirect/Get to prevent duplicate submission on refresh
        self.client.logout()
        forgot_resp = self.client.post('/forgot/', {'email': self.res_a.email})
        self.assertEqual(forgot_resp.status_code, 302)
        self.assertEqual(forgot_resp.url, '/forgot/?sent=1')

    def test_smtp_password_reset_failure_handled_gracefully(self):
        with patch('django.contrib.auth.forms.PasswordResetForm.save', side_effect=smtplib.SMTPException('SMTP down')):
            web_resp = self.client.post('/forgot/', {'email': self.res_a.email}, follow=True)
            self.assertEqual(web_resp.status_code, 200)
            api_resp = self.client.post('/api/auth/password-reset/', {'email': self.res_a.email})
            self.assertEqual(api_resp.status_code, 200)

    def test_offline_map_fallback_assets_present(self):
        js_path = Path(settings.BASE_DIR) / 'static' / 'js' / 'app.js'
        js_text = js_path.read_text(encoding='utf-8')
        self.assertIn('createOfflineGridLayer', js_text)
        self.assertIn('attachResilientTiles', js_text)
        self.assertIn('tile.openstreetmap.org', js_text)

        self.create_report(self.res_a)
        self.client.force_login(self.off_a)
        off_home = self.client.get('/official/')
        self.assertContains(off_home, 'id="overviewMapStatus"')

    def test_standard_features_registration_login_dashboard_profile(self):
        # 1. Registration enforces Resident role and hashes password
        reg = self.client.post(
            '/register/',
            {
                'full_name': 'Juan Dela Cruz',
                'email': 'juan@test.ph',
                'password': 'Str0ng#User99',
                'password2': 'Str0ng#User99',
                'barangay': self.brgy_a.pk,
                'contact_number': '09171234567',
                'consent': 'on',
                'role': 'Official',
            },
        )
        self.assertEqual(reg.status_code, 302)
        juan = User.objects.get(email='juan@test.ph')
        self.assertEqual(juan.role, 'Resident')
        self.assertTrue(juan.password.startswith('argon2$'))

        # 2. Blank login does not trigger lockout; valid login routes to role dashboard
        blank = self.client.post('/login/', {'email': '', 'password': ''})
        self.assertContains(blank, 'Please enter both your email and password.')
        login_resp = self.client.post('/login/', {'email': 'juan@test.ph', 'password': 'Str0ng#User99'})
        self.assertEqual(login_resp.status_code, 302)
        self.assertEqual(self.client.get('/', follow=True).redirect_chain[-1][0], '/app/')

        # 3. Profile view & update
        prof = self.client.post(
            '/profile/',
            {'full_name': 'Juan M. Dela Cruz', 'email': 'juan@test.ph', 'contact_number': '09181234567'},
        )
        self.assertEqual(prof.status_code, 302)
        juan.refresh_from_db()
        self.assertEqual(juan.full_name, 'Juan M. Dela Cruz')

        # 4. Logout terminates session
        self.assertEqual(self.client.post('/logout/').status_code, 302)
        self.assertEqual(self.client.get('/profile/').status_code, 302)
