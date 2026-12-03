"""Production deployment readiness tests (health check, custom 404, security middleware order)."""
from django.conf import settings
from django.test import TestCase, override_settings
from core.models import Barangay, User


class ProductionDeploymentTests(TestCase):
    def setUp(self):
        self.barangay, _ = Barangay.objects.get_or_create(
            name='Tisa',
            city_municipality='Cebu City',
            defaults={'province': 'Cebu'},
        )
        self.user = User.objects.create_user(
            'prod-resident@demo.ph',
            'DemoPass#2026x',
            full_name='Prod Resident',
            role='Resident',
            barangay=self.barangay,
        )

    def test_health_middleware_is_first(self):
        self.assertEqual(settings.MIDDLEWARE[0], 'core.middleware.HealthMiddleware')

    @override_settings(DEBUG=False, SECURE_SSL_REDIRECT=True, ALLOWED_HOSTS=['bantay.onrender.com'])
    def test_healthz_succeeds_over_http_with_internal_host(self):
        response = self.client.get('/healthz', HTTP_HOST='127.0.0.1:10000')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'ok': True})

    @override_settings(DEBUG=False, SECURE_SSL_REDIRECT=False, ALLOWED_HOSTS=['testserver'])
    def test_custom_404_page_for_anonymous_user(self):
        response = self.client.get('/this-route-does-not-exist-xyz/')
        self.assertEqual(response.status_code, 404)
        self.assertContains(response, 'Page not found', status_code=404)
        self.assertNotContains(response, 'DEBUG = True', status_code=404)

    @override_settings(DEBUG=False, SECURE_SSL_REDIRECT=False, ALLOWED_HOSTS=['testserver'])
    def test_custom_404_page_for_authenticated_user(self):
        self.client.force_login(self.user)
        response = self.client.get('/this-route-does-not-exist-xyz/')
        self.assertEqual(response.status_code, 404)
        self.assertContains(response, 'Page not found', status_code=404)
        self.assertNotContains(response, 'DEBUG = True', status_code=404)
