import { isPowered } from '../../src/domain/aircraft-kind.js';
import { ghostTrack, publicRate } from '../../src/application/trial-ghost.js';
import { rankingLimit, rankingRules } from '../../src/application/competition.js';
import { rankingClasses } from '../../src/application/ranking-classes.js';
import { validRingScore, dailyCourse } from '../../src/domain/glide-rings.js';
import { publicName } from '../../src/domain/nickname.js';
import { trialFor } from '../../src/domain/time-trial.js';
import { courseById } from '../../src/domain/courses.js';

// Casual leaderboard. Reject invalid classes, cross-site posts and outliers.
// Scores are client-reported, not verified competition results.
const board = (events,trial) => `WITH ranked AS (
    SELECT *, ROW_NUMBER() OVER(PARTITION BY pilot ORDER BY score,recorded,event) AS place
    FROM best_scores WHERE event IN (${events.map(() => "?").join(",")})
  ) SELECT s.pilot, s.score, s.recorded, p.nickname ${trial?', g.token':''} FROM ranked s
  ${trial?'LEFT JOIN trial_ghosts g ON g.event=s.event AND g.pilot=s.pilot AND g.score=s.score':''}
  LEFT JOIN published_events e ON e.pilot=s.pilot AND e.event=s.event
  LEFT JOIN pilot_profiles p ON p.pilot=e.pilot
  WHERE s.place=1 ORDER BY s.score, s.recorded, s.pilot LIMIT ${rankingLimit}`;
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
  if ((!isPowered(aircraft) && !['ryukai','qx25'].includes(aircraft)) || !/^(day|rain|night|dawn|sunset)-(easy|normal|hard)$/.test(weather)) return error(400);
  const powered = isPowered(aircraft);
  const mode = searchParams.get('mode');
  const trial = powered && mode === 'trial';
  const glide = mode === 'rings';
  if (powered && !trial && env.POWERED_PREVIEW !== '1') return error(404);
  if (mode != null && !trial && (!glide || powered || !weather.startsWith('day-'))) return error(400);
  const id = searchParams.get('course') ?? '1';
  if (!/^[1-9]$/.test(id) || !courseById(+id) || (!powered && id !== '1') || (trial && searchParams.has('course'))) return error(400);
  const route = trial ? trialFor(weather) : courseById(+id);
  const wind = searchParams.get('wind'), date = searchParams.get('date');
  if (glide) {
    const now = Date.now();
    const today = dailyCourse(weather, now);
    const course = date === today.date ? today : dailyCourse(weather, now - 86400000);
    if (date !== course.date || wind !== String(course.wind)) return error(400);
    // A launch just before midnight can still submit to its original board.
    if (request.method === 'POST' && date !== dailyCourse(weather,now-600000).date && date !== today.date) return error(410);
  } else if (wind !== null || date !== null) return error(400);
  const eventKey = ({aircraftId,weather}) => [version, aircraftId, weather].join('/') +
    (glide ? '/'+date : id === '1' ? '' : '/' + id);
  const cookie = request.headers.get('Cookie') ?? '';
  let pilot = cookie.match(/(?:^|;\s*)__Host-flight=([0-9a-f-]{36})(?:;|$)/)?.[1];
  const category = {aircraftId:aircraft,weather,activity:glide ? 'rings' : 'distance',courseId:route.id};
  const { version, key, order } = rankingRules(category);
  const event = eventKey(category);
  const events = rankingClasses(category).map(eventKey);
  const token=searchParams.get('ghost');
  if(token!==null) {
    if(!trial || request.method!=='GET' || !/^[a-f0-9-]{36}$/.test(token)) return error(400);
    const data=await env.DB.prepare(`SELECT g.score,g.trace FROM trial_ghosts g
      JOIN best_scores b USING(event,pilot,score) WHERE g.event=? AND g.token=?`).bind(event,token).all();
    const row=data.results[0];
    return row ? Response.json({score:row.score/100,trace:JSON.parse(row.trace)},{headers}) : error(404);
  }
  const read = env.DB.prepare(board(events,trial)).bind(...events);
  const profile = () => env.DB.prepare('SELECT nickname FROM pilot_profiles WHERE pilot=?').bind(pilot ?? '');
  let result, owner;
  if (request.method === 'POST') {
    if (request.headers.get('Origin') !== origin) return error(403);
    if (request.headers.get('Content-Type') !== 'application/json') return error(415);
    if (!(Number(request.headers.get('Content-Length') ?? Infinity) <= (trial?60000:128))) return error(413);
    const body = await request.json().catch(() => null);
    const score = body?.score, nickname = publicName(body?.nickname);
    if (!nickname || (powered && body.version !== version)) return error(400);
    if (glide ? body.version !== version || !validRingScore(weather,score) : !Number.isSafeInteger(score) || (powered ? score < Math.floor(route.length / 20 * 100) || score > 60000 : score < 1 || score > 200000)) return error(400);
    if (body.trace!==undefined && (!trial || !ghostTrack({trace:body.trace,score:score/100},publicRate) ||
        body.trace.some((n,i)=>Math.abs(n)>[24000,10000,90000,6500,40000,6500][i%6]))) return error(400);
    if (!pilot) {
      pilot = crypto.randomUUID();
      headers.append('Set-Cookie', '__Host-flight=' + pilot + '; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Strict');
    }
    // Every write is conditional on the same name belonging to this cookie.
    // A conflicting name cannot create a score or reveal an older record.
    const recorded=Date.now();
    const traces=[];
    if(trial) {
      // Replacing a best without sharing also retires the old public trace.
      traces.push(env.DB.prepare(`DELETE FROM trial_ghosts WHERE event=? AND pilot=? AND score>?
        AND EXISTS(SELECT 1 FROM pilot_profiles WHERE pilot=? AND nickname=?)`).bind(event,pilot,score,pilot,nickname));
      if(body.trace)traces.push(env.DB.prepare(`INSERT OR IGNORE INTO trial_ghosts(event,pilot,score,token,trace)
        SELECT b.event,b.pilot,b.score,?,? FROM best_scores b JOIN pilot_profiles p ON p.pilot=b.pilot
        WHERE b.event=? AND b.pilot=? AND b.score=? AND p.nickname=?`)
        .bind(crypto.randomUUID(),JSON.stringify(body.trace),event,pilot,score,nickname));
    }
    const batch = await env.DB.batch([
      env.DB.prepare(register).bind(pilot, nickname, nickname.toLowerCase()),
      env.DB.prepare(improve).bind(event, order * score, recorded, pilot, nickname),
      env.DB.prepare(publish).bind(event, pilot, nickname),
      ...traces,read, profile(),
    ]);
    result = batch.at(-2);
    owner = batch.at(-1);
    if (owner.results[0]?.nickname !== nickname) return error(409);
  } else if (request.method === 'GET') {
    result = await read.all();
    if (pilot) owner = await profile().all();
  } else return error(405);
  const rows = result.results.map(row => ({
    [key]: Math.abs(row.score), time: row.recorded, nickname: row.nickname, mine: row.pilot === pilot, ...(row.token && {ghost:row.token}),
  }));
  return Response.json({ rows, nickname: owner?.results[0]?.nickname ?? null }, { headers });
}
