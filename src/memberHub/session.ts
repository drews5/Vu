const key = 'vocal-u-member-session';
const memberKey = 'vocal-u-session-member';
let session = '';
let member = '';

// Other tabs may have signed out or switched accounts on this device.
export function watchSession(token: string) {
  const changed = (event: StorageEvent) => {
    if ((event.key === key || event.key === null) && (event.newValue ?? '') !== token) {
      window.location.reload();
    }
  };
  window.addEventListener('storage', changed);
  return () => window.removeEventListener('storage', changed);
}

export function readMemberSession() {
  try { return localStorage.getItem(key) || session; }
  catch { return session; }
}

export function readMemberId() {
  try { return localStorage.getItem(memberKey) || member; }
  catch { return member; }
}

export function saveMemberSession(token: string, memberId = '') {
  session = token;
  member = memberId;
  try {
    if (token) {
      localStorage.setItem(key, token);
      if (memberId) localStorage.setItem(memberKey, memberId);
    } else {
      localStorage.removeItem(key);
      localStorage.removeItem(memberKey);
    }
  } catch { /* The in-memory session can continue in this tab. */ }
}
