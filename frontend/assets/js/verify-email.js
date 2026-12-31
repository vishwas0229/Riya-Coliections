(() => {
  const token = new URLSearchParams(location.hash.slice(1)).get('verify');
  history.replaceState(null, '', location.pathname);
  const button = document.getElementById('verify-email');
  const message = document.querySelector('[role="status"]');
  if (!/^[0-9a-f]{64}$/.test(token || '')) {
    message.textContent = 'Open the link from your email or request another one from My Profile.';
    button.hidden = true;
    return;
  }
  button.onclick = async () => {
    button.disabled = true;
    try {
      const res = await fetch('/api/auth/verify-email', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({token})
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.message);
      button.hidden = true;
      document.querySelector('h1').textContent = 'Email verified';
      message.textContent = 'You can now place orders with this account.';
    } catch (error) {
      message.textContent = error.message || 'Could not verify your email. Please retry.';
      button.disabled = false;
    }
  };
})();
