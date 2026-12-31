(() => {
  const form = document.getElementById('contact-form');
  const error = document.getElementById('contact-error');
  const success = document.getElementById('contact-success');
  const button = form.querySelector('button');
  const label = button.querySelector('span');
  const message = form.elements.message;
  const counter = document.getElementById('message-length');
  function updateCount() {
    counter.textContent = message.value.length + ' / 2000';
  }
  if (isAuthenticated()) {
    const user = getCurrentUser() || {};
    form.elements.namedItem('name').defaultValue = [user.firstName || user.first_name, user.lastName || user.last_name]
      .filter(Boolean).join(' ');
    form.elements.email.defaultValue = user.email || '';
  }
  message.addEventListener('input', updateCount);
  updateCount();
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (button.disabled) return;
    const fields = Object.fromEntries(new FormData(form));
    error.textContent = '';
    button.disabled = true;
    label.textContent = 'Sending…';
    try {
      const response = await fetch(form.action, {
        method: 'POST',
        headers: {'Content-Type':'application/json'},
        body: JSON.stringify(fields),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        error.textContent = result.message || 'Unable to send the message. Please try again.';
        return;
      }
      success.querySelector('strong').textContent = fields.email;
      form.reset();
      updateCount();
      form.hidden = true;
      success.hidden = false;
      success.querySelector('h2').focus();
    } catch {
      error.textContent = 'Could not confirm delivery. Check your connection before trying again.';
    } finally {
      button.disabled = false;
      label.textContent = 'Send message';
    }
  });
  success.querySelector('button').onclick = () => {
    success.hidden = true;
    form.hidden = false;
    form.elements.namedItem('name').focus();
  };
})();
