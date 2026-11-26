// Transitional adapter for existing layout fixtures. No real credentials or database.
// Snapshot the synthetic fixture before the application removes legacy localStorage.
// The browser under test still restores exclusively through /api/auth/session.
const source = `try {
  window.__fixtureBrowserUser=JSON.parse(localStorage.getItem('bhms_user')||sessionStorage.getItem('__kalirentBrowserSession')||'null');
  if(window.__fixtureBrowserUser)sessionStorage.setItem('__kalirentBrowserSession',JSON.stringify(window.__fixtureBrowserUser));
  window.__sessionUx=JSON.parse(localStorage.getItem('session_ux_fixture')||'null');
  if(window.__sessionUx){
    const RealDate=Date; window.__clockShift=0;
    window.Date=class extends RealDate { constructor(...args){if(args.length)super(...args);else super(RealDate.now()+window.__clockShift);} static now(){return RealDate.now()+window.__clockShift;} };
  }
} catch { window.__fixtureBrowserUser=null; }`;
const introduced = (id, role) => `localStorage.setItem(${JSON.stringify('kalirent:tutorials:v1:' + id + ':' + role)}, '{"introduced":true}');`;
const dashboardSource = source + `
  try {
    const user = window.__fixtureBrowserUser;
    if (user) localStorage.setItem('kalirent:tutorials:v1:' + user.id + ':' + user.role, '{"introduced":true}');
  } catch {}
`;
function bootstrap(request, requestId, send, origin, onError) {
  const route = new URL(request.url).pathname;
  if (
    !['/api/auth/session', '/api/auth/activity', '/api/auth/logout'].includes(route) ||
    request.method !== 'POST'
  )
    return false;
  send('Runtime.evaluate', {
    expression: `(() => {
    const user=window.__fixtureBrowserUser||null, state=window.__sessionUx;
    if(${JSON.stringify(route)}==='/api/auth/logout'){sessionStorage.removeItem('__kalirentBrowserSession');window.__fixtureBrowserUser=null;if(state)state.closed=true;return {logout:true};}
    if(!state)return {user,token:'synthetic-browser-session'};
    const now=Date.now();
    state.created=state.created||now; state.idleAt=state.idleAt||now+state.idle*1000;
    state.absoluteAt=state.absoluteAt||now+state.absolute*1000;
    if(${JSON.stringify(route)}==='/api/auth/logout') { state.closed=true;return {logout:true}; }
    if(state.closed || now>=state.idleAt || now>=state.absoluteAt) {state.closed=true;return {user:null};}
    if(${JSON.stringify(route)}==='/api/auth/activity') {state.activities=(state.activities||0)+1;state.idleAt=now+state.idle*1000;}
    else state.renewals=(state.renewals||0)+1;
    return {user,token:'h.'+btoa(JSON.stringify({sid:'browser-session',iat:Math.floor(now/1000),exp:Math.floor(now/1000)+state.lifetime,
      idle_exp:Math.floor(state.idleAt/1000),session_exp:Math.floor(state.absoluteAt/1000)})).replace(/=/g,'')+'.s'};
  })()`,
    returnByValue: true,
  })
    .then((result) => {
      const state = result.result.value,
        fixture = state.user;
      const user = fixture
        ? {
            ...fixture,
            owner_verification_status: 'approved',
            email_verified_at: '2026-11-01T00:00:00Z',
          }
        : null;
      return send('Fetch.fulfillRequest', {
        requestId,
        responseCode: state.logout ? 204 : user ? 200 : 401,
        responseHeaders: [
          { name: 'Content-Type', value: 'application/json' },
          { name: 'Access-Control-Allow-Origin', value: origin },
          { name: 'Access-Control-Allow-Credentials', value: 'true' },
        ],
        body: state.logout
          ? ''
          : Buffer.from(
              JSON.stringify(
                user ? { user, accessToken: state.token } : { message: 'Sign in required.' },
              ),
            ).toString('base64'),
      });
    })
    .catch(onError);
  return true;
}
module.exports = { source, dashboardSource, introduced, bootstrap };
