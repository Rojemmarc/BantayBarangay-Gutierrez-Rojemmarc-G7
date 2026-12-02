/* Standard interactive UX enhancements for BantayBarangay */
(function () {
  var d = document;
  var $ = function (sel, root) {
    return (root || d).querySelector(sel);
  };

  /* 1. Theme toggle (supports both guest icon button and profile dropdown menu item) */
  var tg = $('#themeToggle');
  var isDarkMode = function () {
    var m = d.documentElement.dataset.theme;
    if (m === 'dark') return true;
    if (m === 'light') return false;
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  };
  if (tg) {
    var paintTheme = function () {
      var dark = isDarkMode();
      if (tg.hasAttribute('data-menu-theme')) {
        var stateEl = $('#themeState');
        if (stateEl) {
          stateEl.textContent = dark ? 'On' : 'Off';
          stateEl.classList.toggle('on', dark);
        }
        tg.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
      } else {
        tg.textContent = dark ? '☀' : '☾';
        tg.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
      }
    };
    paintTheme();
    tg.addEventListener('click', function () {
      var next = isDarkMode() ? 'light' : 'dark';
      d.documentElement.dataset.theme = next;
      try {
        localStorage.setItem('theme', next);
      } catch (e) {}
      paintTheme();
    });
  }

  /* 1a. Profile picture avatar dropdown menu */
  var menuBtn = $('#profileMenuBtn');
  var menuEl = $('#profileMenu');
  if (menuBtn && menuEl) {
    var setMenuOpen = function (open) {
      menuEl.hidden = !open;
      menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    };
    menuBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      setMenuOpen(menuEl.hidden);
    });
    d.addEventListener('click', function (e) {
      if (!menuEl.hidden && !menuEl.contains(e.target) && !menuBtn.contains(e.target)) {
        setMenuOpen(false);
      }
    });
    d.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !menuEl.hidden) {
        setMenuOpen(false);
        menuBtn.focus();
      }
    });
  }

  /* 1b. Lag-aware skeleton loading & top progress bar on slow navigation/requests */
  var navBar = $('#navProgress');
  var pageContent = $('#pageContent');
  var pageSkeleton = $('#pageSkeleton');
  var skelTimer = null;

  var startNavLoading = function () {
    if (navBar) {
      navBar.classList.remove('done');
      navBar.classList.add('active');
    }
    if (skelTimer) clearTimeout(skelTimer);
    skelTimer = setTimeout(function () {
      if (pageContent && pageSkeleton) {
        pageContent.hidden = true;
        pageSkeleton.hidden = false;
      }
    }, 180);
  };

  var resetNavLoading = function () {
    if (skelTimer) {
      clearTimeout(skelTimer);
      skelTimer = null;
    }
    if (navBar) {
      navBar.classList.remove('active');
      navBar.classList.add('done');
    }
    if (pageContent && pageSkeleton) {
      pageSkeleton.hidden = true;
      pageContent.hidden = false;
    }
  };

  d.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    var link = e.target.closest('a[href]');
    if (!link) return;
    var href = link.getAttribute('href') || '';
    if (!href || href.startsWith('#') || link.target === '_blank' || link.hasAttribute('download')) return;
    if (href.indexOf('export.csv') !== -1) return;
    try {
      var targetUrl = new URL(link.href, location.href);
      if (targetUrl.origin !== location.origin) return;
      if (targetUrl.pathname === location.pathname && targetUrl.search === location.search && targetUrl.hash) return;
    } catch (err) {
      return;
    }
    startNavLoading();
  });

  /* Image skeleton crossfade */
  d.querySelectorAll('.skel-media img').forEach(function (img) {
    var wrap = img.closest('.skel-media');
    if (!wrap) return;
    var markLoaded = function () {
      wrap.classList.add('loaded');
    };
    if (img.complete && img.naturalWidth > 0) {
      markLoaded();
    } else {
      img.addEventListener('load', markLoaded, { once: true });
      img.addEventListener('error', markLoaded, { once: true });
    }
  });

  /* 2. Accessible confirmation modal + double-submit guard */
  var confirmModal = $('#confirmModal');
  var confirmMessage = $('#confirmMessage');
  var confirmProceed = $('#confirmProceed');
  var pendingForm = null;

  if (confirmModal && confirmProceed) {
    confirmProceed.addEventListener('click', function () {
      if (!pendingForm) return;
      var form = pendingForm;
      pendingForm = null;
      form.dataset.confirmed = '1';
      confirmModal.close();
      form.requestSubmit ? form.requestSubmit() : form.submit();
    });
    confirmModal.addEventListener('close', function () {
      pendingForm = null;
    });
  }

  d.addEventListener('submit', function (e) {
    var f = e.target;
    if (f.dataset.confirm && f.dataset.confirmed !== '1') {
      if (confirmModal && typeof confirmModal.showModal === 'function' && confirmMessage) {
        e.preventDefault();
        pendingForm = f;
        confirmMessage.textContent = f.dataset.confirm;
        confirmModal.showModal();
        return;
      }
      if (!window.confirm(f.dataset.confirm)) {
        e.preventDefault();
        return;
      }
    }
    if (f.dataset.nobusy !== undefined || f.method === 'get') {
      if (f.method === 'get') startNavLoading();
      return;
    }
    if (f.dataset.busy) {
      e.preventDefault();
      return;
    }
    f.dataset.busy = '1';
    startNavLoading();
    var btn = e.submitter || $('button:not([type=button])', f);
    if (btn) {
      setTimeout(function () {
        btn.dataset.label = btn.textContent;
        btn.disabled = true;
        btn.textContent = 'Please wait…';
      }, 0);
    }
  });

  window.addEventListener('pageshow', function (e) {
    resetNavLoading();
    if (e.persisted) {
      location.reload();
      return;
    }
    d.querySelectorAll('form[data-busy]').forEach(function (f) {
      delete f.dataset.busy;
      delete f.dataset.confirmed;
      f.querySelectorAll('button[disabled]').forEach(function (b) {
        b.disabled = false;
        if (b.dataset.label) b.textContent = b.dataset.label;
      });
    });
  });

  /* 3. Password show/hide toggles */
  d.querySelectorAll('[data-pw-toggle]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var input = d.getElementById(btn.dataset.pwToggle);
      if (!input) return;
      var showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      btn.textContent = showing ? 'Show' : 'Hide';
      btn.setAttribute('aria-pressed', showing ? 'false' : 'true');
    });
  });

  /* 4. Live password strength hint */
  d.querySelectorAll('[data-pw-strength]').forEach(function (input) {
    var out = d.getElementById(input.dataset.pwStrength);
    if (!out) return;
    var update = function () {
      var v = input.value || '';
      if (!v) {
        out.textContent = 'Use at least 8 characters with letters, numbers, and symbols.';
        return;
      }
      var score = 0;
      if (v.length >= 8) score++;
      if (v.length >= 12) score++;
      if (/[A-Z]/.test(v) && /[a-z]/.test(v)) score++;
      if (/[0-9]/.test(v) && /[^A-Za-z0-9]/.test(v)) score++;
      var labels = ['Weak', 'Fair', 'Good', 'Strong', 'Very strong'];
      out.textContent = 'Password strength: ' + labels[score];
    };
    input.addEventListener('input', update);
  });

  /* 5. Live minimum character counter */
  d.querySelectorAll('[data-char-min]').forEach(function (field) {
    var min = parseInt(field.dataset.charMin, 10) || 0;
    var out = d.getElementById(field.dataset.charOut);
    if (!out) return;
    var update = function () {
      var len = field.value.trim().length;
      if (len >= min) {
        out.textContent = len + ' characters (meets minimum of ' + min + ')';
        out.classList.add('ok');
      } else {
        out.textContent = len + ' / ' + min + ' minimum characters';
        out.classList.remove('ok');
      }
    };
    update();
    field.addEventListener('input', update);
  });

  /* 6. Instant photo upload previews & client-side check */
  d.querySelectorAll('[data-photo-input]').forEach(function (input) {
    var previewEl = d.getElementById(input.dataset.photoPreview);
    var statusEl = d.getElementById(input.dataset.photoStatus);
    var maxFiles = parseInt(input.dataset.maxFiles || '3', 10);
    if (!previewEl) return;

    input.addEventListener('change', function () {
      previewEl.innerHTML = '';
      var files = Array.prototype.slice.call(input.files || []);
      var warnings = [];
      if (files.length > maxFiles) {
        warnings.push('You selected ' + files.length + ' photos; maximum allowed is ' + maxFiles + '.');
      }
      files.forEach(function (file) {
        var card = d.createElement('div');
        card.className = 'preview-item';
        var tooBig = file.size > 5 * 1024 * 1024;
        var badType = file.type !== 'image/jpeg' && file.type !== 'image/png';
        if (tooBig || badType) {
          card.classList.add('invalid');
          warnings.push(file.name + ': must be JPG or PNG up to 5 MB.');
        }
        var img = d.createElement('img');
        img.alt = file.name;
        img.src = URL.createObjectURL(file);
        img.onload = function () {
          URL.revokeObjectURL(img.src);
        };
        var meta = d.createElement('div');
        meta.className = 'meta';
        meta.textContent = file.name + ' (' + Math.max(1, Math.round(file.size / 1024)) + ' KB)';
        card.appendChild(img);
        card.appendChild(meta);
        previewEl.appendChild(card);
      });
      if (statusEl) {
        statusEl.textContent = warnings.length ? warnings.join(' ') : files.length ? files.length + ' photo(s) ready to upload.' : '';
        statusEl.className = warnings.length ? 'field-error' : 'field-hint';
      }
    });
  });

  /* 7. Photo lightbox modal */
  var lightbox = $('#photoLightbox');
  var lightboxImg = $('#lightboxImg');
  if (lightbox && lightboxImg) {
    d.addEventListener('click', function (e) {
      var img = e.target.closest('img[data-lightbox]');
      if (!img || typeof lightbox.showModal !== 'function') return;
      lightboxImg.src = img.src;
      lightboxImg.alt = img.alt || 'Report photo';
      lightbox.showModal();
    });
  }

  /* 8. Print report trigger */
  d.querySelectorAll('[data-print]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      window.print();
    });
  });

  /* 8b. Progressive scroll-reveal & smooth metric count-up */
  var reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var revealNodes = Array.prototype.slice.call(d.querySelectorAll('[data-reveal]'));
  if (!reducedMotion && revealNodes.length && 'IntersectionObserver' in window) {
    d.documentElement.classList.add('js-anim');
    revealNodes.forEach(function (el) {
      var idx = parseInt(el.dataset.stagger || '0', 10);
      if (idx > 0) el.style.setProperty('--reveal-delay', Math.min(idx * 65, 360) + 'ms');
    });
    var io = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08, rootMargin: '0px 0px -24px 0px' }
    );
    revealNodes.forEach(function (el) {
      io.observe(el);
    });
  }

  if (!reducedMotion) {
    d.querySelectorAll('[data-count]').forEach(function (el) {
      var target = parseInt(el.dataset.count, 10);
      if (!Number.isFinite(target) || target <= 0) return;
      var duration = 650;
      var start = performance.now();
      var step = function (now) {
        var p = Math.min(1, (now - start) / duration);
        var eased = 1 - Math.pow(1 - p, 3);
        el.textContent = String(Math.round(target * eased));
        if (p < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  }

  /* 9. Leaflet maps (single-pin picker / detail view + Official multi-pin overview) */
  if (window.L) {
    var createOfflineGridLayer = function () {
      var OfflineGrid = L.GridLayer.extend({
        createTile: function (coords) {
          var tile = d.createElement('canvas');
          var size = this.getTileSize();
          tile.width = size.x;
          tile.height = size.y;
          var ctx = tile.getContext('2d');
          var dark = isDarkMode();
          ctx.fillStyle = dark ? '#162133' : '#f1f5f9';
          ctx.fillRect(0, 0, size.x, size.y);
          ctx.strokeStyle = dark ? 'rgba(148,163,184,0.18)' : 'rgba(30,58,95,0.12)';
          ctx.lineWidth = 1;
          for (var i = 0; i <= size.x; i += 64) {
            ctx.beginPath();
            ctx.moveTo(i + 0.5, 0);
            ctx.lineTo(i + 0.5, size.y);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(0, i + 0.5);
            ctx.lineTo(size.x, i + 0.5);
            ctx.stroke();
          }
          ctx.strokeStyle = dark ? 'rgba(244,168,37,0.22)' : 'rgba(30,58,95,0.22)';
          ctx.strokeRect(0.5, 0.5, size.x - 1, size.y - 1);
          ctx.fillStyle = dark ? 'rgba(203,213,225,0.55)' : 'rgba(30,58,95,0.48)';
          ctx.font = '11px system-ui, sans-serif';
          ctx.fillText('Offline grid · z' + coords.z, 10, 20);
          return tile;
        },
      });
      return new OfflineGrid({ attribution: 'Offline coordinate grid (BantayBarangay)' });
    };

    var attachResilientTiles = function (map, mapEl, statusEl, isPicker) {
      var clearMapSkel = function () {
        if (mapEl) mapEl.classList.remove('is-loading');
      };
      var offlineMsg = isPicker
        ? 'External map tiles unavailable — offline coordinate grid active. Click the grid or enter latitude and longitude manually.'
        : 'External map tiles unavailable — showing offline coordinate grid with pinned report locations.';

      var activateOfflineGrid = function () {
        clearMapSkel();
        createOfflineGridLayer().addTo(map);
        if (statusEl) statusEl.textContent = offlineMsg;
      };

      if (navigator.onLine === false) {
        activateOfflineGrid();
        return;
      }

      var providers = [
        {
          url: 'https://tile.openstreetmap.de/{z}/{x}/{y}.png',
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
        },
        {
          url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
        },
      ];
      var idx = 0;
      var currentLayer = null;
      var switchedToOffline = false;

      var loadProvider = function (providerIndex) {
        if (currentLayer) map.removeLayer(currentLayer);
        var provider = providers[providerIndex];
        var failed = false;
        currentLayer = L.tileLayer(provider.url, {
          attribution: provider.attribution,
          maxZoom: 19,
        }).addTo(map);
        currentLayer.on('load', clearMapSkel);
        currentLayer.on('tileerror', function () {
          if (failed || switchedToOffline) return;
          failed = true;
          if (providerIndex + 1 < providers.length) {
            idx = providerIndex + 1;
            loadProvider(idx);
          } else {
            switchedToOffline = true;
            map.removeLayer(currentLayer);
            activateOfflineGrid();
          }
        });
      };

      loadProvider(idx);
      setTimeout(clearMapSkel, 3500);
    };

    d.querySelectorAll('[data-map]').forEach(function (el) {
      var lat = parseFloat(el.dataset.lat);
      var lng = parseFloat(el.dataset.lng);
      var pick = el.hasAttribute('data-pick');
      var la = $('#latitude');
      var lo = $('#longitude');
      var status = $('#mapStatus');
      var has = !pick || (la && la.value && lo && lo.value);

      if (pick && has) {
        lat = parseFloat(la.value);
        lng = parseFloat(lo.value);
        has = Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
        if (!has) {
          lat = parseFloat(el.dataset.lat);
          lng = parseFloat(el.dataset.lng);
        }
      }

      el.classList.add('is-loading');
      var map = L.map(el).setView([lat, lng], 15);
      attachResilientTiles(map, el, status, pick);

      var marker = null;
      var putPin = function (ll) {
        if (marker) marker.setLatLng(ll);
        else marker = L.circleMarker(ll, { radius: 10, color: '#1E3A5F', fillColor: '#F4A825', fillOpacity: 1 }).addTo(map);
      };
      if (has) putPin([lat, lng]);

      requestAnimationFrame(function () {
        map.invalidateSize();
      });
      window.addEventListener('resize', function () {
        map.invalidateSize();
      });

      if (pick && la && lo) {
        var pinText = $('#pinText');
        var setCoords = function (a, o) {
          la.value = a.toFixed(6);
          lo.value = o.toFixed(6);
          var ll = L.latLng(a, o);
          putPin(ll);
          map.setView(ll, Math.max(map.getZoom(), 16));
          if (pinText) pinText.textContent = 'Pinned: ' + la.value + ', ' + lo.value;
        };
        var syncInputs = function () {
          var a = parseFloat(la.value);
          var o = parseFloat(lo.value);
          if (la.value && lo.value && Number.isFinite(a) && Number.isFinite(o) && a >= -90 && a <= 90 && o >= -180 && o <= 180) {
            var ll = L.latLng(a, o);
            putPin(ll);
            map.setView(ll, Math.max(map.getZoom(), 15));
            if (pinText) pinText.textContent = 'Pinned: ' + a.toFixed(6) + ', ' + o.toFixed(6);
          } else if ((!la.value || !lo.value) && pinText) {
            pinText.textContent = 'No pin yet';
          }
        };
        map.on('click', function (ev) {
          setCoords(ev.latlng.lat, ev.latlng.lng);
        });
        la.addEventListener('input', syncInputs);
        lo.addEventListener('input', syncInputs);

        var gpsBtn = $('#useLocationBtn');
        if (gpsBtn) {
          gpsBtn.addEventListener('click', function () {
            if (!navigator.geolocation) {
              if (status) status.textContent = 'Geolocation is not supported by this browser.';
              return;
            }
            gpsBtn.disabled = true;
            if (status) status.textContent = 'Detecting your current location…';
            navigator.geolocation.getCurrentPosition(
              function (pos) {
                gpsBtn.disabled = false;
                setCoords(pos.coords.latitude, pos.coords.longitude);
                if (status) status.textContent = 'Location pinned from your device GPS.';
              },
              function () {
                gpsBtn.disabled = false;
                if (status) status.textContent = 'Could not detect location. Click the map or enter coordinates manually.';
              },
              { enableHighAccuracy: true, timeout: 10000 }
            );
          });
        }
      }
    });

    /* Official multi-pin overview map */
    var overviewEl = $('[data-overview-map]');
    var dataEl = $('#mapPointsData');
    if (overviewEl && dataEl) {
      var points = [];
      try {
        points = JSON.parse(dataEl.textContent || '[]');
      } catch (e) {}
      if (points.length) {
        overviewEl.classList.add('is-loading');
        var overviewMap = L.map(overviewEl).setView([points[0].lat, points[0].lng], 14);
        attachResilientTiles(overviewMap, overviewEl, $('#overviewMapStatus'), false);
        var bounds = [];
        points.forEach(function (pt) {
          var color = pt.is_emergency ? '#DC2626' : '#1E3A5F';
          var fill = pt.is_emergency ? '#FCA5A5' : '#F4A825';
          var wrap = d.createElement('div');
          var link = d.createElement('a');
          link.href = pt.url;
          link.textContent = pt.title;
          link.style.fontWeight = '700';
          var meta = d.createElement('div');
          meta.textContent = pt.category + ' · ' + pt.status;
          meta.style.fontSize = '0.82rem';
          wrap.appendChild(link);
          wrap.appendChild(meta);
          L.circleMarker([pt.lat, pt.lng], { radius: 9, color: color, fillColor: fill, fillOpacity: 0.95 })
            .addTo(overviewMap)
            .bindPopup(wrap);
          bounds.push([pt.lat, pt.lng]);
        });
        if (bounds.length > 1) {
          overviewMap.fitBounds(bounds, { padding: [24, 24], maxZoom: 16 });
        }
        var detailsParent = overviewEl.closest('details');
        if (detailsParent) {
          detailsParent.addEventListener('toggle', function () {
            if (detailsParent.open) {
              setTimeout(function () {
                overviewMap.invalidateSize();
                if (bounds.length > 1) overviewMap.fitBounds(bounds, { padding: [24, 24], maxZoom: 16 });
              }, 80);
            }
          });
        }
      }
    }
  } else if ($('[data-map]')) {
    var mapStatus = $('#mapStatus');
    if (mapStatus) mapStatus.textContent = 'The map could not be initialized. Enter the latitude and longitude manually below.';
  }
})();
