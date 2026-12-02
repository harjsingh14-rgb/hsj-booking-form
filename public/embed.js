/* HSJ booking form embed.
   Paste on the landing page where the form should appear:
   <div id="hsj-booking"></div>
   <script src="https://YOUR-FORM-ADDRESS/embed.js" async></script>
*/
(function () {
  var script = document.currentScript || document.querySelector('script[src*="embed.js"]');
  var origin = new URL(script.src).origin;
  var mount = document.getElementById('hsj-booking');
  if (!mount) return;
  // Pass ad click and campaign details through to the form. No personal data.
  var keep = ['reset', 'fbclid', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
  var from = new URLSearchParams(location.search), to = new URLSearchParams();
  keep.forEach(function (k) { if (from.get(k)) to.set(k, from.get(k)); });
  to.set('page', location.origin + location.pathname);
  var frame = document.createElement('iframe');
  frame.src = origin + '/form/?' + to.toString();
  frame.title = 'Book your call';
  frame.style.cssText = 'width:100%;border:0;min-height:480px;display:block;';
  frame.setAttribute('scrolling', 'no');
  mount.appendChild(frame);
  window.addEventListener('message', function (e) {
    if (e.origin !== origin || !e.data) return;
    if (e.data.type === 'hsj-booking-height' && e.data.height > 0 && e.data.height < 5000) { frame.style.minHeight = '0'; frame.style.height = Math.ceil(e.data.height) + 'px'; }
    if (e.data.type === 'hsj-booking-booked') {
      // Browser pixel event, de-duplicated against the server event by the shared event id.
      // When we are about to leave for the thank-you page, that page sends the event instead,
      // so it is not cut off by the page change.
      var leaving = false;
      if (e.data.redirect) { try { sessionStorage.setItem('hsj_sched', String(e.data.eventId || '')); leaving = true; } catch (err) {} }
      if (!leaving && typeof window.fbq === 'function') window.fbq('track', 'Schedule', {}, { eventID: e.data.eventId });
      try { window.dispatchEvent(new CustomEvent('hsj-booked', { detail: e.data })); } catch (err) {}
      if (e.data.redirect) { try { var to = new URL(e.data.redirect, origin); if (to.protocol === 'https:') window.location.href = to.href; } catch (err) {} }
    }
  });
})();
