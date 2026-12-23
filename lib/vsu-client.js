const API_BASE = 'https://c1-student.vsu.edu.ph';
const PORTAL_ORIGIN = 'https://my.vsu.edu.ph';
const TIMEOUT_MS = 15_000;

function upstreamHeaders(token, hasBody = false) {
  return {
    Accept: 'application/json',
    Origin: PORTAL_ORIGIN,
    Referer: `${PORTAL_ORIGIN}/`,
    ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Token token=${token}` } : {}),
  };
}

async function requestJson(fetchImpl, url, options) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const result = await fetchImpl(url, { ...options, redirect: 'error', signal: controller.signal });
    if (!result.ok) {
      const error = new Error(`VSU request failed with ${result.status}`);
      error.status = result.status;
      throw error;
    }
    return await result.json();
  } finally {
    clearTimeout(timer);
  }
}

function normalizeSubject(record, index) {
  const subject = record?.offer?.subject ?? {};
  const grade = record?.grade ?? {};
  const finalStatus = record?.grade_status?.final ?? {};
  return {
    id: String(record?.id ?? `${subject.subject_no ?? 'subject'}-${index}`),
    code: String(subject.subject_no ?? 'Unknown subject'),
    title: String(subject.description ?? ''),
    units: Number(subject.units) || 0,
    academic: subject.academic !== false,
    credited: grade.credited !== false,
    final: grade.final ?? null,
    completion: grade.completion ?? null,
    remark: String(grade.remark ?? ''),
    approved: finalStatus.approved === true,
    pending: finalStatus.pending === true || finalStatus.approved !== true,
    statusLabel: String(finalStatus.status_label ?? (finalStatus.approved ? 'Approved' : 'Pending')),
    updatedAt: finalStatus.updated_at ?? null,
  };
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  async function run() {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await worker(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

export async function fetchAcademicRecord({ username, password, fetchImpl = fetch }) {
  let token = null;
  try {
    const session = await requestJson(fetchImpl, `${API_BASE}/api/sessions`, {
      method: 'POST',
      headers: upstreamHeaders(null, true),
      body: JSON.stringify({ username, password }),
    });
    token = session?.user?.api_auth_token;
    if (!token) throw Object.assign(new Error('Authentication failed'), { code: 'AUTH' });

    const headers = upstreamHeaders(token);
    const enrolled = await requestJson(fetchImpl, `${API_BASE}/api/students/enrolled_sems?force=true`, { headers });
    const terms = Array.isArray(enrolled?.year_periods) ? enrolled.year_periods : [];
    const semesters = await mapLimit(terms, 2, async (term) => {
      const base = {
        id: `${term.year}-${term.period}`,
        year: String(term.year ?? ''),
        period: String(term.period ?? ''),
        name: String(term.name ?? `Period ${term.period ?? ''}`),
      };
      try {
        const query = new URLSearchParams({ sy_year: term.year, sy_period: term.period });
        const payload = await requestJson(fetchImpl, `${API_BASE}/api/students/grades?${query}`, { headers });
        const records = Array.isArray(payload?.grades) ? payload.grades : [];
        return { ...base, status: 'ok', subjects: records.map(normalizeSubject) };
      } catch {
        return { ...base, status: 'error', subjects: [], message: 'This semester could not be loaded. Try refreshing it.' };
      }
    });
    return { semesters, syncedAt: new Date().toISOString() };
  } catch (error) {
    if (error.code === 'AUTH' || error.status === 401 || error.status === 403 || error.status === 422) {
      throw Object.assign(new Error('Invalid VSU username or password.'), { code: 'AUTH' });
    }
    throw Object.assign(new Error('The VSU grade service is unavailable. Please try again.'), { code: 'UPSTREAM' });
  } finally {
    token = null;
    password = null;
  }
}
