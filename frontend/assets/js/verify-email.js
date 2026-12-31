(() => {
  const params = new URLSearchParams(location.hash.slice(1));
  const changing = params.has('change');
  const token = params.get(changing ? 'change' : 'verify');
  history.replaceState(null, '', location.pathname);
  const button = document.getElementById('verify-email');
  const message = document.querySelector('[role="status"]');
  if (changing) {
    document.querySelector('h1').textContent = 'Confirm your new email';
    message.textContent = 'Confirm only if you requested this change. This signs you out on all devices.';
    button.textContent = 'Confirm email change';
  }
  if (!/^[0-9a-f]{64}$/.test(token || '')) {
    message.textContent = 'Open the link from your email or request another one from My Profile.';
    button.hidden = true;
    return;
  }
  button.onclick = async () => {
    button.disabled = true;
    try {
      const res = await fetch(changing ? '/api/auth/confirm-email' : '/api/auth/verify-email', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({token})
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.message);
      button.hidden = true;
      document.querySelector('h1').textContent = 'Email verified';
      if (changing) {
        message.textContent = 'Your new email is ready. Sign in again to continue.';
        const link = document.querySelector('.verify-card a');
        link.textContent = 'Sign in';
        link.href = '/pages/login.html';
        for (const prefix of ['riya', 'admin']) {
          try {
            if (JSON.parse(localStorage.getItem(prefix + '_user_data'))?.id !== result.data.user_id) continue;
            for (const key of ['auth_token', 'user_data', 'refresh_token']) localStorage.removeItem(prefix + '_' + key);
            if (prefix === 'riya') localStorage.removeItem('refresh_token');
          } catch { /* The server has already revoked every session. */ }
        }
      } else message.textContent = 'You can now place orders with this account.';
    } catch (error) {
      message.textContent = error.message || 'Could not verify your email. Please retry.';
      button.disabled = false;
    }
  };
})();
