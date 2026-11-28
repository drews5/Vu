const key = 'vocal-u-member-session';
const memberKey = 'vocal-u-session-member';
let session = '';
let member = '';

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
