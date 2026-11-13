// ============================================================================
// Link between the 3D simulator page (the "house + cloud", host) and the
// dashboard page (a remote client, like Grafana / a phone app).
// Both pages are served from the same site, so they talk over a
// BroadcastChannel: no server needed, works on localhost and on Firebase Hosting.
//
// host → dashboard
//   snapshot  {state, counts, s3, lambdas}           every SNAPSHOT_MS and on changes
//   history   {timestream, mqtt, cloudwatch, dynamodb, sns, snapshot}   answer to hello
//   mqtt      {msg}    cloudwatch {entry}   sns {entry}   dynamodb {table, item}
//   ts        {measure, t, v}   flow {nodes, alert, delay}   toast {title, sub, kind}
//   frame     {url, t}          simulated CCTV frame (JPEG data URL) while requested
//   bye                         the simulator tab is closing
// dashboard → host
//   hello                       (re)send me everything
//   action    {name, args}      call actions[name](...args) (same API as the buttons)
//   cctv      {}                keep streaming CCTV frames for CCTV_LEASE_MS
// Every host message carries `host` (random id) so a dashboard follows one simulator.
// ============================================================================
export const CHANNEL = 'smart-home-iot/v1';
export const SNAPSHOT_MS = 500;
export const HOST_TIMEOUT_MS = 3000;   // no message for this long = simulator offline
export const CCTV_LEASE_MS = 3000;     // the dashboard renews its CCTV request more often than this
export const HISTORY_LINES = 300;      // log lines replayed to a dashboard that connects
