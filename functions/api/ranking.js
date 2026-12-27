import { rankingClasses } from '../../src/application/ranking-classes.js';
import { glideVersion, validRingScore, dailyCourse } from '../../src/domain/glide-rings.js';
import { publicName } from '../../src/domain/nickname.js';
import { courseById, courseVersion } from '../../src/domain/courses.js';

// Casual leaderboard. Reject invalid classes, cross-site posts and outliers.
// Scores are client-reported, not verified competition results.
const board = events => `WITH ranked AS (
    SELECT *, ROW_NUMBER() OVER(PARTITION BY pilot ORDER BY score,recorded,event) AS place
    FROM best_scores WHERE event IN (${events.map(() => "?").join(",")})
  ) SELECT s.pilot, s.score, s.recorded, p.nickname FROM ranked s
  LEFT JOIN published_events e ON e.pilot=s.pilot AND e.event=s.event
  LEFT JOIN pilot_profiles p ON p.pilot=e.pilot
  WHERE s.place=1 ORDER BY s.score, s.recorded, s.pilot LIMIT 5`;
const register = 'INSERT OR IGNORE INTO pilot_profiles(pilot,nickname,name_key) VALUES(?,?,?)';
const publish = `INSERT OR IGNORE INTO published_events(pilot,event)
  SELECT pilot, ? FROM pilot_profiles WHERE pilot=? AND nickname=?`;
const improve = `INSERT INTO best_scores (event,pilot,score,recorded) SELECT ?, pilot, ?, ? FROM pilot_profiles WHERE pilot=? AND nickname=?
  ON CONFLICT(event,pilot) DO UPDATE SET score=excluded.score, recorded=excluded.recorded
  WHERE excluded.score < best_scores.score`;

export async function onRequest({ request, env }) {
  const { searchParams, origin } = new URL(request.url);
  const aircraft = searchParams.get('aircraft'), weather = searchParams.get('weather');
  const headers = new Headers({ 'Cache-Control': 'private, no-store' });
  const error = status => new Response(null, { status, headers });
  if (!['ryukai','qx25','ren'].includes(aircraft) || !/^(day|rain|night|dawn|sunset)-(easy|normal|hard)$/.test(weather)) return error(400);
  const rings = aircraft === 'ren';
  if (rings && env.POWERED_PREVIEW !== '1') return error(404);
  const mode = searchParams.get('mode');
  const glide = mode === 'rings';
  if (mode != null && (!glide || rings || !weather.startsWith('day-'))) return error(400);
  const id = searchParams.get('course') ?? '1';
  if (!/^[1-9]$/.test(id) || !courseById(+id) || (!rings && id !== '1')) return error(400);
  const wind = searchParams.get('wind'), date = searchParams.get('date');
  if (glide) {
    const now = Date.now();
    const today = dailyCourse(weather, now);
    const course = date === today.date ? today : dailyCourse(weather, now - 86400000);
    if (date !== course.date || wind !== String(course.wind)) return error(400);
    // A launch just before midnight can still submit to its original board.
    if (request.method === 'POST' && date !== dailyCourse(weather,now-600000).date && date !== today.date) return error(410);
  } else if (wind !== null || date !== null) return error(400);
  const eventKey = ({aircraftId,weather}) => [glide ? glideVersion : rings ? courseVersion : 'v1', aircraftId, weather].join('/') +
    (glide ? '/'+date : id === '1' ? '' : '/' + id);
  const cookie = request.headers.get('Cookie') ?? '';
  let pilot = cookie.match(/(?:^|;\s*)__Host-flight=([0-9a-f-]{36})(?:;|$)/)?.[1];
  const category = {aircraftId:aircraft,weather,activity:glide ? 'rings' : 'distance'};
  const event = eventKey(category);
  const events = rankingClasses(category).map(eventKey);
  const read = env.DB.prepare(board(events)).bind(...events);
  const profile = () => env.DB.prepare('SELECT nickname FROM pilot_profiles WHERE pilot=?').bind(pilot ?? '');
  let result, owner;
  if (request.method === 'POST') {
    if (request.headers.get('Origin') !== origin) return error(403);
    if (request.headers.get('Content-Type') !== 'application/json') return error(415);
    if (!(Number(request.headers.get('Content-Length') ?? Infinity) <= 128)) return error(413);
    const body = await request.json().catch(() => null);
    const score = body?.score, nickname = publicName(body?.nickname);
    if (!nickname || (rings && body.version !== courseVersion)) return error(400);
    if (glide ? body.version !== glideVersion || !validRingScore(weather,score) : !Number.isSafeInteger(score) || (rings ? score < Math.floor(courseById(+id).length / 20 * 100) || score > 60000 : score < 1 || score > 200000)) return error(400);
    if (!pilot) {
      pilot = crypto.randomUUID();
      headers.append('Set-Cookie', '__Host-flight=' + pilot + '; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Strict');
    }
    // Every write is conditional on the same name belonging to this cookie.
    // A conflicting name cannot create a score or reveal an older record.
    const batch = await env.DB.batch([
      env.DB.prepare(register).bind(pilot, nickname, nickname.toLowerCase()),
      env.DB.prepare(improve).bind(event, rings ? score : -score, Date.now(), pilot, nickname),
      env.DB.prepare(publish).bind(event, pilot, nickname),
      read, profile(),
    ]);
    result = batch[3];
    owner = batch[4];
    if (owner.results[0]?.nickname !== nickname) return error(409);
  } else if (request.method === 'GET') {
    result = await read.all();
    if (pilot) owner = await profile().all();
  } else return error(405);
  const rows = result.results.map(row => ({
    [glide ? 'points' : rings ? 'cs' : 'cm']: Math.abs(row.score), time: row.recorded, nickname: row.nickname, mine: row.pilot === pilot,
  }));
  return Response.json({ rows, nickname: owner?.results[0]?.nickname ?? null }, { headers });
}
