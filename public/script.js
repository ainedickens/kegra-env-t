(function () {
  'use strict';

  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- Header scroll state ---------- */
  var header = document.getElementById('siteHeader');
  var toTop  = document.getElementById('toTop');

  function onScroll() {
    var y = window.scrollY || window.pageYOffset;
    if (header) header.classList.toggle('is-scrolled', y > 24);
    if (toTop)  toTop.classList.toggle('is-visible', y > 620);
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* ---------- Mobile navigation ---------- */
  var toggle    = document.getElementById('navToggle');
  var mobileNav = document.getElementById('mobileNav');

  function setMenu(open) {
    if (!toggle || !mobileNav) return;
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'Close navigation menu' : 'Open navigation menu');
    mobileNav.classList.toggle('is-open', open);
  }

  if (toggle && mobileNav) {
    toggle.addEventListener('click', function (e) {
      e.stopPropagation();
      setMenu(toggle.getAttribute('aria-expanded') !== 'true');
    });
    mobileNav.addEventListener('click', function (e) {
      if (e.target.closest('a')) setMenu(false);
    });
    document.addEventListener('click', function (e) {
      if (toggle.getAttribute('aria-expanded') !== 'true') return;
      if (!mobileNav.contains(e.target) && !toggle.contains(e.target)) setMenu(false);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') {
        setMenu(false);
        toggle.focus();
      }
    });
    window.addEventListener('resize', function () {
      if (window.innerWidth >= 960 && toggle.getAttribute('aria-expanded') === 'true') setMenu(false);
    });
  }

  /* ---------- Scroll reveal ---------- */
  var revealEls = document.querySelectorAll('.reveal');

  if ('IntersectionObserver' in window && !reduceMotion) {
    var revealObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          revealObserver.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -60px 0px' });
    revealEls.forEach(function (el) { revealObserver.observe(el); });
  } else {
    revealEls.forEach(function (el) { el.classList.add('is-visible'); });
  }

  /* ---------- Animated counters ---------- */
  var counters = document.querySelectorAll('[data-count]');

  function animateCounter(el) {
    var target = parseInt(el.getAttribute('data-count'), 10) || 0;
    var suffix = el.getAttribute('data-suffix') || '';
    var duration = 1500;
    var start = null;
    function format(n) { return n.toLocaleString('en-US'); }
    if (reduceMotion) {
      el.innerHTML = format(target) + (suffix ? '<span class="suffix">' + suffix + '</span>' : '');
      return;
    }
    function step(timestamp) {
      if (start === null) start = timestamp;
      var progress = Math.min((timestamp - start) / duration, 1);
      var eased = 1 - Math.pow(1 - progress, 3);
      var value = Math.round(target * eased);
      el.innerHTML = format(value) + (suffix ? '<span class="suffix">' + suffix + '</span>' : '');
      if (progress < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  if ('IntersectionObserver' in window) {
    var counterObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          animateCounter(entry.target);
          counterObserver.unobserve(entry.target);
        }
      });
    }, { threshold: 0.6 });
    counters.forEach(function (el) { counterObserver.observe(el); });
  } else {
    counters.forEach(animateCounter);
  }

  /* ---------- Ecosystem tabs (home page) ---------- */
  var tabs   = Array.prototype.slice.call(document.querySelectorAll('.tab'));
  var panels = Array.prototype.slice.call(document.querySelectorAll('.tabpanel'));

  function activateTab(index) {
    tabs.forEach(function (tab, i) {
      var selected = i === index;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      panels[i].classList.toggle('is-active', selected);
    });
  }

  if (tabs.length && panels.length === tabs.length) {
    tabs.forEach(function (tab, i) {
      tab.addEventListener('click', function () { activateTab(i); });
      tab.addEventListener('keydown', function (e) {
        var next = null;
        if (e.key === 'ArrowRight') next = (i + 1) % tabs.length;
        if (e.key === 'ArrowLeft')  next = (i - 1 + tabs.length) % tabs.length;
        if (e.key === 'Home')       next = 0;
        if (e.key === 'End')        next = tabs.length - 1;
        if (next !== null) {
          e.preventDefault();
          activateTab(next);
          tabs[next].focus();
        }
      });
    });
  }

  /* ---------- Ecosystem rail scroll-spy ---------- */
  var ecoBlocks = document.querySelectorAll('.eco-block[id]');
  var ecoLinks  = document.querySelectorAll('.rail-link[data-target]');

  if (ecoBlocks.length && ecoLinks.length && 'IntersectionObserver' in window) {
    var ecoObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var id = entry.target.getAttribute('id');
        ecoLinks.forEach(function (link) {
          var active = link.getAttribute('data-target') === id;
          link.classList.toggle('is-active', active);
          if (active) link.setAttribute('aria-current', 'true');
          else link.removeAttribute('aria-current');
        });
      });
    }, { rootMargin: '-40% 0px -50% 0px', threshold: 0 });
    ecoBlocks.forEach(function (b) { ecoObserver.observe(b); });
  }

  /* ---------- Project filter ---------- */
  var filterChips  = document.querySelectorAll('.filter-chip[data-filter]');
  var projectCards = document.querySelectorAll('[data-project-grid] [data-project-card]');
  var emptyState   = document.querySelector('.project-empty');
  var filterStatus = document.getElementById('filterStatus');

  if (filterChips.length && projectCards.length) {
    filterChips.forEach(function (chip) {
      chip.addEventListener('click', function () {
        var filter = chip.getAttribute('data-filter');
        filterChips.forEach(function (c) {
          var active = c === chip;
          c.classList.toggle('is-active', active);
          c.setAttribute('aria-pressed', String(active));
        });
        var visibleCount = 0;
        projectCards.forEach(function (card) {
          var categories = (card.getAttribute('data-category') || '').split(/\s+/);
          var matches = filter === 'all' || categories.indexOf(filter) !== -1;
          card.classList.toggle('is-hidden', !matches);
          if (matches) visibleCount++;
        });
        if (emptyState) emptyState.hidden = visibleCount > 0;
        if (filterStatus) {
          var label = filter === 'all' ? 'all projects' : filter;
          filterStatus.textContent = 'Showing ' + visibleCount + ' ' + label +
            ' project' + (visibleCount === 1 ? '' : 's');
        }
      });
    });
  }

  /* ---------- Active nav link on scroll ---------- */
  var sections = Array.prototype.slice.call(document.querySelectorAll('main section[id]'));
  var navLinks = Array.prototype.slice.call(document.querySelectorAll('.nav-desktop a[href^="#"]'));

  if ('IntersectionObserver' in window && sections.length && navLinks.length) {
    var navObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var id = entry.target.getAttribute('id');
        navLinks.forEach(function (link) {
          link.classList.toggle('is-active', link.getAttribute('href') === '#' + id);
        });
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    sections.forEach(function (s) { navObserver.observe(s); });
  }

  /* ---------- Back to top ---------- */
  if (toTop) {
    toTop.addEventListener('click', function () {
      window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
    });
  }

  /* ---------- Newsletter (AJAX to /newsletter) ---------- */
  var newsletterForm = document.getElementById('newsletterForm');
  var newsletterNote = document.getElementById('formNote');

  if (newsletterForm && newsletterNote) {
    newsletterForm.addEventListener('submit', function (e) {
      e.preventDefault();

      var input = newsletterForm.querySelector('input[type="email"]');
      if (!input || !input.value || !input.checkValidity()) {
        newsletterNote.textContent = 'Please enter a valid email address.';
        if (input) input.focus();
        return;
      }

      var submitBtn = newsletterForm.querySelector('button[type="submit"]');
      if (submitBtn) submitBtn.disabled = true;
      newsletterNote.textContent = 'Subscribing…';

      fetch('/newsletter', {
        method: 'POST',
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: 'email=' + encodeURIComponent(input.value)
      })
        .then(function (res) { return res.json(); })
        .then(function (data) {
          newsletterNote.textContent = data.message || 'Subscribed. Thank you!';
          if (data.ok) newsletterForm.reset();
        })
        .catch(function () {
          newsletterNote.textContent = 'Something went wrong. Please try again.';
        })
        .then(function () {
          if (submitBtn) submitBtn.disabled = false;
        });
    });
  }

  /* ---------- Donation widget (multi-currency + annual) ---------- */
  (function () {
    var donateAmountRadios = document.querySelectorAll('input[name="donation-amount"]');
    var donateFreqRadios   = document.querySelectorAll('input[name="donation-freq"]');
    var customAmountInput  = document.getElementById('customAmount');
    var impactPreviewEl    = document.getElementById('impactPreview');
    var donateBtnText      = document.querySelector('.donate-btn-text');
    var donateBtn          = document.getElementById('donateBtn');
    var currencySelect     = document.getElementById('donateCurrency');

    if (!impactPreviewEl || (!donateAmountRadios.length && !customAmountInput)) return;

    /* Approximate exchange rates (1 USD = X). Update here when rates drift. */
    var RATES = { USD: 1, UGX: 3700, EUR: 0.92, GBP: 0.79, KES: 129 };
    var SYMBOLS = { USD: '$', UGX: 'UGX ', EUR: '€', GBP: '£', KES: 'KES ' };
    var TREES_PER_USD = 3;
    var previousCurrency = 'USD';

    function getCurrency() {
      return currencySelect ? currencySelect.value : 'USD';
    }
    function toUSD(amount, currency) {
      return amount / (RATES[currency] || 1);
    }
    function fromUSD(amountUSD, currency) {
      return amountUSD * (RATES[currency] || 1);
    }

    /* Compact format for the small preset cards — keeps them narrow */
    function formatCompact(amount, currency) {
      var rounded = Math.round(amount);
      if (currency === 'UGX' || currency === 'KES') {
        if (rounded >= 1000000) return (rounded / 1000000).toFixed(2).replace(/\.?0+$/, '') + 'M';
        if (rounded >= 100000) return Math.round(rounded / 1000) + 'k';
        if (rounded >= 1000) return (rounded / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
      }
      if (currency === 'USD') return '$' + rounded.toLocaleString('en-US');
      if (currency === 'EUR') return '€' + rounded.toLocaleString('en-US');
      if (currency === 'GBP') return '£' + rounded.toLocaleString('en-US');
      return rounded.toLocaleString('en-US');
    }

    /* Full format for the impact preview and button */
    function formatFull(amount, currency) {
      var symbol = SYMBOLS[currency] || (currency + ' ');
      var rounded = Math.round(amount);
      return symbol + rounded.toLocaleString('en-US');
    }

    /* Update preset card labels + custom prefix when currency changes */
    function refreshPresets() {
      var currency = getCurrency();
      donateAmountRadios.forEach(function (radio) {
        /* Store the canonical USD value once, on first run */
        if (!radio.dataset.usd) {
          radio.dataset.usd = radio.value;
        }
        var usdVal = parseFloat(radio.dataset.usd) || 0;
        var newVal = Math.round(fromUSD(usdVal, currency));
        radio.value = newVal;
        var card = radio.closest('.amount-card');
        if (card) {
          var valueEl = card.querySelector('.amount-value');
          if (valueEl) valueEl.textContent = formatCompact(newVal, currency);
          /* Tree count text stays the same — it is currency-independent */
        }
      });
      var prefixEl = document.querySelector('.custom-prefix');
      if (prefixEl) prefixEl.textContent = SYMBOLS[currency] || currency;
    }

    function getAmountUSD() {
      var currency = getCurrency();
      if (customAmountInput && customAmountInput.value) {
        return toUSD(parseFloat(customAmountInput.value) || 0, currency);
      }
      var selected = document.querySelector('input[name="donation-amount"]:checked');
      if (selected) {
        return parseFloat(selected.dataset.usd || selected.value) || 0;
      }
      return 0;
    }

    function getAmountDisplay() {
      if (customAmountInput && customAmountInput.value) {
        return parseFloat(customAmountInput.value) || 0;
      }
      var selected = document.querySelector('input[name="donation-amount"]:checked');
      if (selected) return parseFloat(selected.value) || 0;
      return 0;
    }

    function updateImpact() {
      var currency = getCurrency();
      var freqEl = document.querySelector('input[name="donation-freq"]:checked');
      var freq = freqEl ? freqEl.value : 'once';

      var amountUSD = getAmountUSD();
      var displayAmount = getAmountDisplay();

      if (amountUSD <= 0) {
        impactPreviewEl.innerHTML = 'Choose an amount to see your impact.';
        if (donateBtnText) donateBtnText.textContent = 'Donate now';
        return;
      }

      var trees = Math.round(amountUSD * TREES_PER_USD);
      var freqPhrase;
      if (freq === 'monthly') freqPhrase = 'every month';
      else if (freq === 'annual') freqPhrase = 'every year';
      else freqPhrase = 'as a one-time gift';

      var displayStr = formatFull(displayAmount, currency);

      impactPreviewEl.innerHTML =
        'Your <strong>' + displayStr + '</strong> ' + freqPhrase +
        ' will plant approximately <strong>' + trees.toLocaleString('en-US') +
        ' native trees</strong>.';

      if (donateBtnText) {
        if (freq === 'monthly') donateBtnText.textContent = 'Give ' + displayStr + ' monthly';
        else if (freq === 'annual') donateBtnText.textContent = 'Give ' + displayStr + ' annually';
        else donateBtnText.textContent = 'Donate ' + displayStr;
      }
    }

    donateAmountRadios.forEach(function (radio) {
      radio.addEventListener('change', function () {
        if (customAmountInput) customAmountInput.value = '';
        updateImpact();
      });
    });

    if (customAmountInput) {
      customAmountInput.addEventListener('input', function () {
        if (customAmountInput.value) {
          donateAmountRadios.forEach(function (r) { r.checked = false; });
        }
        updateImpact();
      });
    }

    donateFreqRadios.forEach(function (radio) {
      radio.addEventListener('change', updateImpact);
    });

    if (currencySelect) {
      currencySelect.addEventListener('change', function () {
        var newCurrency = getCurrency();
        /* If a custom amount is typed, convert it to the new currency */
        if (customAmountInput && customAmountInput.value) {
          var oldVal = parseFloat(customAmountInput.value) || 0;
          var usdVal = toUSD(oldVal, previousCurrency);
          customAmountInput.value = Math.round(fromUSD(usdVal, newCurrency));
        }
        previousCurrency = newCurrency;
        refreshPresets();
        updateImpact();
      });
    }

    if (donateBtn) {
      donateBtn.addEventListener('click', function () {
        impactPreviewEl.innerHTML =
          '<strong>Sorry</strong> — payment integration is coming soon. For now, kindly get in touch with our Offices.';
      });
    }

    refreshPresets();
    updateImpact();
  })();

  /* ---------- Contact quick-route pre-fill ---------- */
  var routeCards    = document.querySelectorAll('.route-card[data-route]');
  var subjectSelect = document.getElementById('cf-subject');
  var contactFormEl = document.getElementById('contactForm');

  if (routeCards.length && subjectSelect && contactFormEl) {
    routeCards.forEach(function (card) {
      card.addEventListener('click', function () {
        var route = card.getAttribute('data-route');
        var map = { general: 'general', press: 'press', partnerships: 'partnerships' };
        var value = map[route] || '';
        if (value) subjectSelect.value = value;
        setTimeout(function () {
          var nameInput = contactFormEl.querySelector('#cf-name');
          if (nameInput) nameInput.focus({ preventScroll: true });
        }, 400);
      });
    });
  }

  /* ---------- Legal page TOC scroll-spy ---------- */
  var legalSections = document.querySelectorAll('.legal-block[id]');
  var tocLinks      = document.querySelectorAll('.toc-link[data-target]');

  if (legalSections.length && tocLinks.length && 'IntersectionObserver' in window) {
    var tocObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var id = entry.target.getAttribute('id');
        tocLinks.forEach(function (link) {
          var active = link.getAttribute('data-target') === id;
          link.classList.toggle('is-active', active);
          if (active) link.setAttribute('aria-current', 'true');
          else link.removeAttribute('aria-current');
        });
      });
    }, { rootMargin: '-30% 0px -60% 0px', threshold: 0 });
    legalSections.forEach(function (s) { tocObserver.observe(s); });
  }

  /* ---------- 404 recovery search ---------- */
  var recoverySearch = document.getElementById('recoverySearch');
  var recoveryCards  = document.querySelectorAll('.recovery-card[data-keywords]');
  var recoveryEmpty  = document.getElementById('recoveryEmpty');

  if (recoverySearch && recoveryCards.length) {
    recoverySearch.addEventListener('input', function () {
      var q = recoverySearch.value.trim().toLowerCase();
      var visible = 0;
      recoveryCards.forEach(function (card) {
        var keywords = (card.getAttribute('data-keywords') || '').toLowerCase();
        var text = card.textContent.toLowerCase();
        var matches = !q || keywords.indexOf(q) !== -1 || text.indexOf(q) !== -1;
        card.classList.toggle('is-hidden', !matches);
        if (matches) visible++;
      });
      if (recoveryEmpty) recoveryEmpty.classList.toggle('is-visible', visible === 0);
    });
  }

  /* ---------- Footer year ---------- */
  var yearEl = document.getElementById('year');
  if (yearEl) yearEl.textContent = new Date().getFullYear();

    /* ---------- Hero cursor-follow glow ---------- */
  (function () {
    var heroes = document.querySelectorAll('.page-hero, .legal-hero, .project-detail-hero');
    if (!heroes.length) return;
    if (!window.matchMedia('(pointer: fine)').matches) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    heroes.forEach(function (hero) {
      hero.addEventListener('mousemove', function (e) {
        var rect = hero.getBoundingClientRect();
        hero.style.setProperty('--mx', (e.clientX - rect.left) + 'px');
        hero.style.setProperty('--my', (e.clientY - rect.top) + 'px');
      });
      hero.addEventListener('mouseleave', function () {
        hero.style.setProperty('--mx', '-100px');
        hero.style.setProperty('--my', '-100px');
      });
    });
  })();

    /* ---------- Hero slideshow (additive, isolated) ---------- */
  (function () {
    var slides = Array.prototype.slice.call(
      document.querySelectorAll('.hero-bg .hero-slide')
    );
    if (slides.length < 2) return;

    var bg = slides[0].closest('.hero-bg');
    if (!bg) return;

    bg.classList.add('has-slides');

    if (reduceMotion) return;

    var current = 0;
    var timer = null;
    var delay = 3500;

    function show(next) {
      slides[current].classList.remove('is-active');
      current = (next + slides.length) % slides.length;
      slides[current].classList.add('is-active');
    }

    function start() {
      if (timer !== null) return;
      timer = window.setInterval(function () {
        show(current + 1);
      }, delay);
    }

    function stop() {
      if (timer === null) return;
      window.clearInterval(timer);
      timer = null;
    }

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) stop();
      else start();
    });

    if (!document.hidden) start();
  })();

  /* ---------- Side-media slideshow (additive, isolated) ---------- */
  (function () {
    var slides = Array.prototype.slice.call(
      document.querySelectorAll('.side-media--slideshow .side-slide')
    );
    if (slides.length < 2) return;
    if (reduceMotion) return;

    var current = 0;
    var timer = null;
    var delay = 5500;

    function show(next) {
      slides[current].classList.remove('is-active');
      current = (next + slides.length) % slides.length;
      slides[current].classList.add('is-active');
    }
    function start() {
      if (timer !== null) return;
      timer = window.setInterval(function () { show(current + 1); }, delay);
    }
    function stop() {
      if (timer === null) return;
      window.clearInterval(timer);
      timer = null;
    }
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) stop(); else start();
    });
    if (!document.hidden) start();
  })();

  /* ---------- What We Do — index ↔ dial hover link ---------- */
  (function () {
    var indexItems = document.querySelectorAll('.hero-index li');
    var nodes = document.querySelectorAll('.dial-node');
    if (!indexItems.length || !nodes.length) return;

    function setActive(pillar) {
      indexItems.forEach(function (li, i) {
        li.classList.toggle('is-active', String(i + 1) === pillar);
      });
      nodes.forEach(function (node) {
        node.classList.toggle('is-active', node.getAttribute('data-pillar') === pillar);
      });
    }
    function clearActive() {
      indexItems.forEach(function (li) { li.classList.remove('is-active'); });
      nodes.forEach(function (node) { node.classList.remove('is-active'); });
    }

    indexItems.forEach(function (li, i) {
      li.addEventListener('mouseenter', function () { setActive(String(i + 1)); });
      li.addEventListener('mouseleave', clearActive);
    });

    nodes.forEach(function (node) {
      var pillar = node.getAttribute('data-pillar');
      node.addEventListener('mouseenter', function () { setActive(pillar); });
      node.addEventListener('mouseleave', clearActive);
      node.addEventListener('click', function () {
        var target = document.getElementById('pillars');
        if (target) target.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth' });
      });
    });
  })();

})();