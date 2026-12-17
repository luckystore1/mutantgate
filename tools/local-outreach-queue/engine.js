/*! local-outreach-queue engine v1.0.0 — dependency-free UMD (browser tab + QuickJS tests).
 *  CSV/JSON/xlsx-free import, E.164 normalisation, {Variable} templates,
 *  wa.me / mailto link building, queue state and export. No network, no DOM. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LocalOutreachQueue = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var VERSION = '1.0.0';
  var FREE_ROW_LIMIT = 25;

  var STATUSES = [
    { id: 'queued', label: 'Queued', note: 'not contacted yet' },
    { id: 'sent', label: 'Sent', note: 'you sent it, no answer yet' },
    { id: 'replied', label: 'Replied', note: 'an answer came back' },
    { id: 'skipped', label: 'Skipped', note: 'do not contact' }
  ];
  var STATUS_IDS = ['queued', 'sent', 'replied', 'skipped'];

  /* Countries the tool normalises into E.164. `trunk` is the national prefix
   * that is dropped when the number is written without a country code
   * (Korea 0, Italy none). natMin/natMax are the national significant number
   * lengths, used to tell "too short" from "fine". */
  var COUNTRIES = [
    { iso: 'KR', dial: '82', name: 'South Korea', trunk: '0', natMin: 8, natMax: 10, prefix: '^(?:10|2|3[1-3]|4[2]|5[1-4]|6[1-4]|70|80|60|50[0-9]|30[0-9])', mobile: '^10', mobileLen: 10 },
    { iso: 'US', dial: '1', name: 'United States', trunk: '', natMin: 10, natMax: 10, prefix: '^[2-9]' },
    { iso: 'CA', dial: '1', name: 'Canada', trunk: '', natMin: 10, natMax: 10, prefix: '^[2-9]' },
    { iso: 'GB', dial: '44', name: 'United Kingdom', trunk: '0', natMin: 9, natMax: 10 },
    { iso: 'JP', dial: '81', name: 'Japan', trunk: '0', natMin: 9, natMax: 10 },
    { iso: 'CN', dial: '86', name: 'China', trunk: '0', natMin: 10, natMax: 11 },
    { iso: 'TW', dial: '886', name: 'Taiwan', trunk: '0', natMin: 8, natMax: 9 },
    { iso: 'HK', dial: '852', name: 'Hong Kong', trunk: '', natMin: 8, natMax: 8 },
    { iso: 'SG', dial: '65', name: 'Singapore', trunk: '', natMin: 8, natMax: 8 },
    { iso: 'AU', dial: '61', name: 'Australia', trunk: '0', natMin: 9, natMax: 9 },
    { iso: 'NZ', dial: '64', name: 'New Zealand', trunk: '0', natMin: 8, natMax: 10 },
    { iso: 'IN', dial: '91', name: 'India', trunk: '0', natMin: 10, natMax: 10 },
    { iso: 'ID', dial: '62', name: 'Indonesia', trunk: '0', natMin: 9, natMax: 12 },
    { iso: 'VN', dial: '84', name: 'Vietnam', trunk: '0', natMin: 9, natMax: 10 },
    { iso: 'TH', dial: '66', name: 'Thailand', trunk: '0', natMin: 8, natMax: 9 },
    { iso: 'PH', dial: '63', name: 'Philippines', trunk: '0', natMin: 10, natMax: 10 },
    { iso: 'MY', dial: '60', name: 'Malaysia', trunk: '0', natMin: 9, natMax: 10 },
    { iso: 'DE', dial: '49', name: 'Germany', trunk: '0', natMin: 6, natMax: 11 },
    { iso: 'FR', dial: '33', name: 'France', trunk: '0', natMin: 9, natMax: 9 },
    { iso: 'ES', dial: '34', name: 'Spain', trunk: '', natMin: 9, natMax: 9 },
    { iso: 'IT', dial: '39', name: 'Italy', trunk: '', natMin: 9, natMax: 10 },
    { iso: 'NL', dial: '31', name: 'Netherlands', trunk: '0', natMin: 9, natMax: 9 },
    { iso: 'BR', dial: '55', name: 'Brazil', trunk: '0', natMin: 10, natMax: 11 },
    { iso: 'MX', dial: '52', name: 'Mexico', trunk: '', natMin: 10, natMax: 10 },
    { iso: 'AE', dial: '971', name: 'United Arab Emirates', trunk: '0', natMin: 8, natMax: 9 },
    { iso: 'SA', dial: '966', name: 'Saudi Arabia', trunk: '0', natMin: 9, natMax: 9 },
    { iso: 'TR', dial: '90', name: 'Türkiye', trunk: '0', natMin: 10, natMax: 10 },
    { iso: 'ZA', dial: '27', name: 'South Africa', trunk: '0', natMin: 9, natMax: 9 },
    { iso: 'NG', dial: '234', name: 'Nigeria', trunk: '0', natMin: 8, natMax: 10 },
    { iso: 'PL', dial: '48', name: 'Poland', trunk: '', natMin: 9, natMax: 9 },
    { iso: 'UA', dial: '380', name: 'Ukraine', trunk: '0', natMin: 9, natMax: 9 },
    { iso: 'AR', dial: '54', name: 'Argentina', trunk: '0', natMin: 10, natMax: 11 }
  ];

  var COUNTRY_BY_ISO = {};
  var COUNTRY_BY_DIAL = {};
  (function () {
    for (var i = 0; i < COUNTRIES.length; i++) {
      COUNTRY_BY_ISO[COUNTRIES[i].iso] = COUNTRIES[i];
      if (!COUNTRY_BY_DIAL[COUNTRIES[i].dial]) COUNTRY_BY_DIAL[COUNTRIES[i].dial] = COUNTRIES[i];
    }
  }());

  /* Header names that mean each field, in the languages list owners actually
   * export in (Google Contacts, Naver address book, WhaTap/Excel sheets). */
  var FIELD_ALIASES = {
    name: ['name', 'fullname', 'full name', 'contact', 'contact name', 'customer', 'customer name', 'client', 'first name', '이름', '성명', '고객명', '고객', '담당자', '名前', '氏名'],
    phone: ['phone', 'phonenumber', 'phone number', 'mobile', 'mobile number', 'mobile phone', 'tel', 'telephone', 'whatsapp', 'whatsapp number', 'cell', 'cellphone', '휴대폰', '휴대전화', '전화', '전화번호', '연락처', '핸드폰', '電話', '携帯'],
    email: ['email', 'e-mail', 'email address', 'mail', 'e mail', '이메일', '메일', 'メール', 'メールアドレス'],
    company: ['company', 'company name', 'business', 'business name', 'organization', 'organisation', 'org', 'shop', 'store', 'brand', '업체', '업체명', '회사', '회사명', '상호', '가게', '매장', '会社', '店舗'],
    note: ['note', 'notes', 'memo', 'remark', 'remarks', 'comment', 'message', '메모', '비고', '참고', '備考'],
    followUp: ['followup', 'follow up', 'follow-up', 'follow up date', 'next contact', 'next follow up', '팔로업', '재연락', '다음연락'],
    status: ['status', 'stage', '상태', '진행상태'],
    sentAt: ['sent at', 'sentat', 'sent on', 'sent date', 'last sent', '발송일시', '발송일'],
    lastContact: ['last contact', 'last contacted', 'last order', 'last purchase', '최근연락', '최근주문', '방문일']
  };

  var FIELDS = ['name', 'phone', 'email', 'company', 'note'];

  function normKey(s) {
    return String(s == null ? '' : s).toLowerCase().replace(/[\s_\-./]+/g, ' ').trim();
  }

  /* ---------- CSV ---------- */

  function detectDelimiter(text) {
    var sample = String(text).split(/\r?\n/).slice(0, 12).join('\n');
    var best = ',', bestCount = -1;
    var cands = [',', ';', '\t', '|'];
    for (var i = 0; i < cands.length; i++) {
      var d = cands[i];
      var count = 0, inQ = false;
      for (var j = 0; j < sample.length; j++) {
        var ch = sample.charAt(j);
        if (ch === '"') inQ = !inQ;
        else if (!inQ && ch === d) count++;
      }
      if (count > bestCount) { bestCount = count; best = d; }
    }
    return bestCount > 0 ? best : ',';
  }

  /* RFC 4180 enough of it: quoted fields, doubled quotes inside them,
   * newlines inside quotes, CRLF, and a UTF-8 BOM at the start. */
  function parseCsvRows(text, delim) {
    var s = String(text == null ? '' : text);
    if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
    var d = delim || detectDelimiter(s);
    var rows = [], row = [], field = '', inQ = false, i = 0;
    while (i < s.length) {
      var ch = s.charAt(i);
      if (inQ) {
        if (ch === '"') {
          if (s.charAt(i + 1) === '"') { field += '"'; i += 2; continue; }
          inQ = false; i++; continue;
        }
        field += ch; i++; continue;
      }
      if (ch === '"') { inQ = true; i++; continue; }
      if (ch === d) { row.push(field); field = ''; i++; continue; }
      if (ch === '\r') { i++; continue; }
      if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; continue; }
      field += ch; i++;
    }
    if (field.length || row.length) { row.push(field); rows.push(row); }
    return rows.filter(function (r) {
      for (var i = 0; i < r.length; i++) if (String(r[i]).trim() !== '') return true;
      return false;
    });
  }

  function looksLikeHeader(cells) {
    var joined = cells.map(normKey);
    for (var f = 0; f < FIELDS.length; f++) {
      var alias = FIELD_ALIASES[FIELDS[f]];
      for (var a = 0; a < alias.length; a++) {
        if (joined.indexOf(normKey(alias[a])) !== -1) return true;
      }
    }
    return false;
  }

  function cellsToObjects(headers, cells) {
    var obj = {};
    for (var i = 0; i < headers.length; i++) {
      obj[headers[i]] = cells[i] == null ? '' : String(cells[i]).trim();
    }
    return obj;
  }

  function uniqueHeaders(cells) {
    var out = [], seen = {};
    for (var i = 0; i < cells.length; i++) {
      var h = String(cells[i] == null ? '' : cells[i]).trim();
      if (!h) h = 'column ' + (i + 1);
      var key = h, n = 2;
      while (seen[key]) { key = h + ' (' + n + ')'; n++; }
      seen[key] = true;
      out.push(key);
    }
    return out;
  }

  function parseCSV(text) {
    var rows = parseCsvRows(text);
    if (!rows.length) return { headers: [], rows: [], headerless: false, delimiter: ',' };
    var headerless = !looksLikeHeader(rows[0]);
    var headers = headerless
      ? uniqueHeaders(rows[0].map(function (_, i) { return 'column ' + (i + 1); }))
      : uniqueHeaders(rows[0]);
    var body = headerless ? rows : rows.slice(1);
    var out = [];
    for (var i = 0; i < body.length; i++) {
      if (!body[i].length) continue;
      out.push(cellsToObjects(headers, body[i]));
    }
    return {
      headers: headers, rows: out, headerless: headerless,
      delimiter: detectDelimiter(text)
    };
  }

  function parseJSON(text) {
    var data;
    try { data = JSON.parse(String(text)); }
    catch (e) { throw new Error('That is not valid JSON: ' + e.message); }
    if (data && !Array.isArray(data) && Array.isArray(data.contacts)) data = data.contacts;
    if (data && !Array.isArray(data) && Array.isArray(data.rows)) data = data.rows;
    if (!Array.isArray(data)) throw new Error('Expected a JSON array of objects, or {"contacts": [...]}');
    if (!data.length) return { headers: [], rows: [], headerless: false };
    var first = data[0];
    if (Array.isArray(first)) {
      var headerless = !looksLikeHeader(first);
      var headers = headerless
        ? first.map(function (_, i) { return 'column ' + (i + 1); })
        : uniqueHeaders(first);
      var rows = [];
      for (var i = headerless ? 0 : 1; i < data.length; i++) {
        if (!Array.isArray(data[i])) continue;
        rows.push(cellsToObjects(headers, data[i]));
      }
      return { headers: headers, rows: rows, headerless: headerless };
    }
    var hset = [], seen = {};
    for (var r = 0; r < data.length; r++) {
      var rec = data[r] || {};
      for (var k in rec) {
        if (!Object.prototype.hasOwnProperty.call(rec, k)) continue;
        if (!seen[k]) { seen[k] = true; hset.push(k); }
      }
    }
    var objs = data.map(function (rec) {
      var o = {}, k;
      for (k in rec) if (Object.prototype.hasOwnProperty.call(rec, k)) o[k] = rec[k] == null ? '' : String(rec[k]).trim();
      return o;
    });
    return { headers: hset, rows: objs, headerless: false };
  }

  /* Sniff the format from the text itself, so "Import" never asks the user
   * which of the two they pasted. */
  function parseAny(text, format) {
    var t = String(text == null ? '' : text).replace(/^\s+/, '');
    var fmt = format || (t.charAt(0) === '[' || t.charAt(0) === '{' ? 'json' : 'csv');
    return fmt === 'json' ? parseJSON(t) : parseCSV(t);
  }

  /* ---------- column mapping ---------- */

  function detectMapping(headers) {
    var map = {};
    var used = {};
    var normalized = headers.map(function (h) { return { raw: h, key: normKey(h) }; });
    FIELDS.concat(['followUp', 'status', 'sentAt', 'lastContact']).forEach(function (field) {
      var aliases = FIELD_ALIASES[field] || [];
      for (var a = 0; a < aliases.length; a++) {
        var want = normKey(aliases[a]);
        for (var i = 0; i < normalized.length; i++) {
          if (used[normalized[i].raw]) continue;
          if (normalized[i].key === want) {
            map[field] = normalized[i].raw;
            used[normalized[i].raw] = true;
            return;
          }
        }
      }
      /* Fall back to a contains match ("Customer Phone (mobile)") only when
       * exactly one header matches, so two similar columns are left to the user. */
      var hits = [];
      for (var j = 0; j < normalized.length; j++) {
        if (used[normalized[j].raw]) continue;
        for (var b = 0; b < aliases.length; b++) {
          var al = normKey(aliases[b]);
          if (al.length >= 4 && normalized[j].key.indexOf(al) !== -1) { hits.push(normalized[j].raw); break; }
        }
      }
      if (hits.length === 1) { map[field] = hits[0]; used[hits[0]] = true; }
    });
    return map;
  }

  /* ---------- phone numbers ---------- */

  function countryOf(iso) {
    if (!iso) return null;
    var key = String(iso).toUpperCase().replace('+', '');
    if (COUNTRY_BY_ISO[key]) return COUNTRY_BY_ISO[key];
    if (COUNTRY_BY_DIAL[key]) return COUNTRY_BY_DIAL[key];
    return null;
  }

  function digitsOnly(s) {
    return String(s == null ? '' : s).replace(/[^0-9]/g, '');
  }

  /* Split "010-1234-5678 / 010-2222-3333" and "+82 10 1234 5678 ext 2" into
   * the pieces a person would read as separate numbers. */
  function splitNumbers(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s) return [];
    var parts = s.split(/\s*(?:\/|;|\||,|\bor\b|\band\b|~|～)\s*/i);
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      if (digitsOnly(parts[i]).length >= 6) out.push(parts[i].trim());
    }
    return out.length ? out : [s];
  }

  function normalizePhoneInner(raw, defaultCountry) {
    var input = String(raw == null ? '' : raw).trim();
    var country = countryOf(defaultCountry) || COUNTRY_BY_ISO.KR;
    var result = {
      raw: input, e164: '', country: '', national: '', valid: false,
      reason: '', warning: '', fixed: false
    };
    if (!input) { result.reason = 'no phone number'; return result; }

    /* "+82 (0)10-1234-5678" and "415-555-2671 ext 12" are the two shapes that
     * make a naive digits-only parse produce a wrong number. */
    var cleaned = input
      .replace(/\s*(?:ext\.?|extension|x)\s*\d+\s*$/i, '')
      .replace(/\(\s*0\s*\)/g, '')
      .trim();
    var pieces = splitNumbers(cleaned);
    if (pieces.length > 1) {
      result.reason = 'more than one number in the cell ("' + input + '") — keep one';
      return result;
    }

    var trimmed = pieces[0];
    var hasPlus = /^\s*\+/.test(trimmed);
    var digits = digitsOnly(trimmed);
    if (!digits) { result.reason = 'no digits in "' + input + '"'; return result; }
    if (/[a-zA-Z]{3,}/.test(trimmed.replace(/ext\.?|extension/gi, ''))) {
      result.reason = 'letters in the number ("' + input + '")';
      return result;
    }

    var dial, national, resolved, explicit = false;
    if (hasPlus) {
      resolved = resolveByDial(digits);
      if (!resolved) { result.reason = '+' + digits + ' does not start with a country code this tool knows'; return result; }
      dial = resolved.dial; national = resolved.national; country = resolved.country; explicit = true;
    } else if (/^00/.test(digits)) {
      resolved = resolveByDial(digits.slice(2));
      if (!resolved) { result.reason = 'international prefix 00 followed by an unknown country code'; return result; }
      dial = resolved.dial; national = resolved.national; country = resolved.country; explicit = true;
    } else {
      var trunk = country.trunk || '';
      var startsWithOwnDial = country.dial && digits.indexOf(country.dial) === 0 &&
        digits.length > country.dial.length + 6;
      if (startsWithOwnDial && numbersEqual(digits.slice(0, country.dial.length), country.dial)) {
        national = digits.slice(country.dial.length);
        if (trunk && national.charAt(0) === trunk) national = national.slice(1);
        dial = country.dial;
        explicit = true;
      } else if (trunk && digits.charAt(0) === trunk) {
        national = digits.slice(1);
        dial = country.dial;
      } else {
        national = digits;
        dial = country.dial;
      }
      if (!national) { result.reason = 'only a country code; no number'; return result; }
    }

    var e164 = '+' + dial + national;
    result.e164 = e164;
    result.country = country ? country.iso : '';
    result.national = national;
    result.fixed = digitsOnly(input) !== digitsOnly(e164);

    var max = 15;
    if (e164.length - 1 > max) {
      result.reason = 'longer than the 15 digits E.164 allows';
      return result;
    }
    var spec = COUNTRY_BY_DIAL[dial] || null;
    if (spec) {
      var min = spec.natMin, mx = spec.natMax;
      if (national.length < min || national.length > mx) {
        result.reason = 'a ' + spec.name + ' number needs ' + (min === mx ? min : min + '–' + mx) +
          ' digits after +' + dial + ' — this has ' + national.length;
        return result;
      }
      /* Without a written country code the default country is only a guess.
       * Say so instead of producing a number that looks valid and dials a
       * stranger: a 10-digit US number read as Korean is +82 4155-552-671. */
      if (spec.prefix && !explicit && !(new RegExp(spec.prefix)).test(national)) {
        result.reason = 'these digits do not look like a ' + spec.name + ' number — set this row\'s country instead of ' + spec.iso;
        return result;
      }
      if (spec.mobile && !explicit && (new RegExp(spec.mobile)).test(national) &&
        spec.mobileLen && national.length !== spec.mobileLen) {
        result.warning = 'a ' + spec.name + ' mobile number is ' + spec.mobileLen +
          ' digits after +' + dial + ' (010-1234-5678) — this has ' + national.length;
      }
    }
    if (national.length < 4) { result.reason = 'too short to be a phone number'; return result; }

    result.valid = true;
    return result;
  }

  /* Nothing that cannot be dialled keeps a country label: it would read as
   * "we know where this is" in the queue and the export. */
  function normalizePhone(raw, defaultCountry) {
    var result = normalizePhoneInner(raw, defaultCountry);
    if (!result.valid) result.country = '';
    return result;
  }

  function numbersEqual(a, b) { return String(a) === String(b); }

  function resolveByDial(digits) {
    for (var len = 1; len <= 3; len++) {
      var code = digits.slice(0, len);
      if (COUNTRY_BY_DIAL[code] && digits.length - len >= 6) {
        return { dial: code, national: digits.slice(len), country: COUNTRY_BY_DIAL[code] };
      }
    }
    return null;
  }

  /* ---------- email ---------- */

  function normalizeEmail(raw) {
    var input = String(raw == null ? '' : raw).trim();
    var out = { raw: input, email: '', valid: false, reason: '' };
    if (!input) { out.reason = 'no email address'; return out; }
    var pieces = input.split(/[;,]/).map(function (s) { return s.trim(); }).filter(Boolean);
    if (pieces.length > 1) { out.reason = 'more than one address in the cell'; return out; }
    var m = /^(?:mailto:)?([^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,})$/.exec(input.replace(/^mailto:/i, ''));
    if (!m) {
      var joined = input.split(/\s+/);
      m = null;
      for (var i = 0; i < joined.length; i++) {
        var c = /^([^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,})$/.exec(joined[i].replace(/[<>]/g, ''));
        if (c) { m = c; break; }
      }
      if (!m) { out.reason = 'not an email address ("' + input + '")'; return out; }
      out.fixed = true;
    }
    var email = m[1].toLowerCase();
    if (/\.\./.test(email) || /^[.-]/.test(email)) { out.reason = 'a dot is in the wrong place'; return out; }
    out.email = email;
    out.valid = true;
    return out;
  }

  /* ---------- contacts ---------- */

  function pick(row, mapping, field) {
    var header = mapping && mapping[field];
    if (!header) return '';
    if (Object.prototype.hasOwnProperty.call(row, header)) return row[header];
    var key = normKey(header);
    for (var k in row) {
      if (Object.prototype.hasOwnProperty.call(row, k) && normKey(k) === key) return row[k];
    }
    return '';
  }

  function contactId(phone, email, index) {
    var key = phone || email || ('row' + index);
    var h = 0;
    for (var i = 0; i < key.length; i++) { h = ((h << 5) - h + key.charCodeAt(i)) | 0; }
    return 'c' + Math.abs(h).toString(36) + index.toString(36);
  }

  function normalizeRows(rows, mapping, opts) {
    var options = opts || {};
    var country = options.defaultCountry || 'KR';
    var keepStatus = options.keepStatus !== false;
    var contacts = [];
    var seenPhone = {}, seenEmail = {};
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i] || {};
      var name = String(pick(row, mapping, 'name') || '').trim();
      var company = String(pick(row, mapping, 'company') || '').trim();
      var note = String(pick(row, mapping, 'note') || '').trim();
      var phone = normalizePhone(pick(row, mapping, 'phone'), country);
      var email = normalizeEmail(pick(row, mapping, 'email'));
      var issues = [];
      if (phone.raw && !phone.valid) issues.push({ field: 'phone', code: 'phone', level: 'error', message: phone.reason });
      if (!phone.raw) issues.push({ field: 'phone', code: 'phone-missing', level: 'warn', message: 'no phone number' });
      if (phone.valid && phone.warning) issues.push({ field: 'phone', code: 'phone-shape', level: 'warn', message: phone.warning });
      if (email.raw && !email.valid) issues.push({ field: 'email', code: 'email', level: 'error', message: email.reason });
      if (!phone.valid && !email.valid) {
        issues.push({ field: 'row', code: 'unreachable', level: 'error', message: 'cannot be reached: no usable phone or email' });
      }
      var c = {
        id: contactId(phone.e164, email.email, i),
        row: i + 1,
        name: name,
        company: company,
        note: note,
        lastContact: String(pick(row, mapping, 'lastContact') || '').trim().slice(0, 40),
        phoneRaw: phone.raw,
        phone: phone.valid ? phone.e164 : '',
        phoneCountry: phone.country,
        phoneValid: !!phone.valid,
        phoneFixed: !!phone.fixed && !!phone.valid,
        phoneError: phone.valid ? '' : phone.reason,
        phoneWarning: phone.warning || '',
        emailRaw: email.raw,
        email: email.email,
        emailValid: !!email.valid,
        emailError: email.valid ? '' : email.reason,
        status: 'queued',
        memo: note,
        followUp: '',
        sentAt: '',
        lastChannel: '',
        issues: issues,
        duplicateOf: ''
      };
      if (keepStatus) {
        var st = String(pick(row, mapping, 'status') || '').trim().toLowerCase();
        var stMatch = matchStatus(st);
        if (stMatch) c.status = stMatch;
        var memo = String(pick(row, mapping, 'note') || '').trim();
        if (memo) c.memo = memo.slice(0, 400);
        var fu = String(pick(row, mapping, 'followUp') || '').trim();
        var fuIso = isoDate(fu);
        if (fuIso) c.followUp = fuIso;
        var sa = String(pick(row, mapping, 'sentAt') || '').trim();
        if (sa) c.sentAt = isoDate(sa) || sa.slice(0, 40);
      }
      if (phone.valid) {
        if (seenPhone[phone.e164]) c.duplicateOf = 'phone:' + seenPhone[phone.e164];
        else seenPhone[phone.e164] = c.row;
      }
      if (email.valid && !c.duplicateOf) {
        if (seenEmail[email.email]) c.duplicateOf = 'email:' + seenEmail[email.email];
        else seenEmail[email.email] = c.row;
      }
      contacts.push(c);
    }
    return contacts;
  }

  /* Same issue list the import computes, rebuilt after an inline edit so the
   * row's warning and block state follow the number the user just typed. */
  function rebuildIssues(c) {
    var issues = [];
    if (c.phoneRaw && !c.phoneValid) {
      issues.push({ field: 'phone', code: 'phone', level: 'error', message: c.phoneError || 'this phone number is not usable' });
    }
    if (!c.phoneRaw) {
      issues.push({ field: 'phone', code: 'phone-missing', level: 'warn', message: 'no phone number' });
    }
    if (c.phoneValid && c.phoneWarning) {
      issues.push({ field: 'phone', code: 'phone-shape', level: 'warn', message: c.phoneWarning });
    }
    if (c.emailRaw && !c.emailValid) {
      issues.push({ field: 'email', code: 'email', level: 'error', message: c.emailError || 'this email address is not usable' });
    }
    if (!c.phoneValid && !c.emailValid) {
      issues.push({ field: 'row', code: 'unreachable', level: 'error', message: 'cannot be reached: no usable phone or email' });
    }
    c.issues = issues;
    return c;
  }

  function matchStatus(value) {
    if (!value) return '';
    var v = normKey(value);
    var synonyms = {
      queued: ['queued', 'queue', 'new', 'pending', 'waiting', 'todo', 'to do', '대기', '미발송'],
      sent: ['sent', 'sent already', 'contacted', 'reached out', 'messaged', 'emailed', '발송완료', '발송', '연락함'],
      replied: ['replied', 'reply', 'answered', 'responded', 'interested', 'in progress', '답장옴', '답장', '회신', '응답'],
      skipped: ['skipped', 'skip', 'do not contact', 'dont contact', 'opt out', 'unsubscribed', 'blocked', '스킵', '제외', '수신거부']
    };
    for (var id in synonyms) {
      if (!Object.prototype.hasOwnProperty.call(synonyms, id)) continue;
      if (synonyms[id].indexOf(v) !== -1) return id;
    }
    return '';
  }

  function isoDate(value) {
    var s = String(value == null ? '' : value).trim();
    if (!s) return '';
    var m = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/.exec(s);
    if (m) return m[1] + '-' + pad2(m[2]) + '-' + pad2(m[3]);
    m = /^(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일$/.exec(s);
    if (m) return m[1] + '-' + pad2(m[2]) + '-' + pad2(m[3]);
    m = /^(\d{1,2})[-./](\d{1,2})[-./](\d{4})$/.exec(s);
    if (m) return m[3] + '-' + pad2(m[1]) + '-' + pad2(m[2]);
    var d = new Date(s);
    if (!isNaN(d.getTime())) {
      return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
    }
    return '';
  }

  function pad2(n) { return (String(n).length === 1 ? '0' : '') + n; }

  /* ---------- templates ---------- */

  function splitName(full) {
    var s = String(full == null ? '' : full).trim();
    if (!s) return { first: '', last: '' };
    var parts = s.split(/\s+/);
    var isKorean = /^[\uac00-\ud7af]+$/.test(s);
    if (parts.length === 1) {
      /* Korean names are written without a space: the first syllable is the
       * family name, the rest is what you greet them by. */
      if (isKorean && s.length >= 2) return { first: s.slice(1), last: s.slice(0, 1) };
      return { first: parts[0], last: '' };
    }
    if (isKorean || /[\u3040-\u30ff\u4e00-\u9fff]/.test(s)) {
      return { first: parts.slice(1).join(' '), last: parts[0] };
    }
    return { first: parts[0], last: parts.slice(1).join(' ') };
  }

  function variablesFor(contact) {
    var nm = splitName(contact.name);
    return {
      name: contact.name || '',
      firstname: nm.first,
      first: nm.first,
      lastname: nm.last,
      last: nm.last,
      company: contact.company || '',
      shop: contact.company || '',
      phone: contact.phone || '',
      email: contact.email || '',
      note: contact.memo || contact.note || '',
      lastorder: contact.lastContact || '',
      lastcontact: contact.lastContact || '',
      me: '',
      mybusiness: '',
      row: String(contact.row || ''),
      today: ''
    };
  }

  function renderTemplate(template, contact, opts) {
    var options = opts || {};
    var vars = variablesFor(contact);
    if (options.today) vars.today = options.today;
    if (options.extra) {
      for (var k in options.extra) {
        if (Object.prototype.hasOwnProperty.call(options.extra, k)) vars[normKey(k).replace(/\s+/g, '')] = options.extra[k];
      }
    }
    var unknown = [], empty = [];
    var text = String(template == null ? '' : template).replace(/\{\s*([^{}]+?)\s*\}/g, function (all, body) {
      var parts = body.split('|');
      var key = normKey(parts[0]).replace(/\s+/g, '');
      var fallback = parts.length > 1 ? parts.slice(1).join('|') : '';
      var has = Object.prototype.hasOwnProperty.call(vars, key);
      if (!has) {
        if (unknown.indexOf(parts[0].trim()) === -1) unknown.push(parts[0].trim());
        return fallback || '';
      }
      var value = vars[key];
      if (!value) {
        if (empty.indexOf(parts[0].trim()) === -1) empty.push(parts[0].trim());
        return fallback;
      }
      return value;
    });
    return { text: text, unknown: unknown, empty: empty };
  }

  function knownVariables(contact) {
    var vars = variablesFor(contact || {});
    var out = [];
    for (var k in vars) {
      if (Object.prototype.hasOwnProperty.call(vars, k) && k !== 'today') out.push(k);
    }
    return out;
  }

  /* ---------- links ---------- */

  function waLink(phoneE164, text) {
    var digits = digitsOnly(phoneE164);
    if (!digits) return '';
    var url = 'https://wa.me/' + digits;
    var body = String(text == null ? '' : text);
    if (body) url += '?text=' + encodeURIComponent(body);
    return url;
  }

  function mailLink(email, subject, body) {
    var to = String(email || '').trim();
    if (!to) return '';
    var params = [];
    if (String(subject || '').trim()) params.push('subject=' + encodeURIComponent(subject));
    if (String(body || '').trim()) params.push('body=' + encodeURIComponent(body));
    return 'mailto:' + to + (params.length ? '?' + params.join('&') : '');
  }

  /* ---------- queue summary and export ---------- */

  function summarize(contacts, today) {
    var s = {
      total: contacts.length, queued: 0, sent: 0, replied: 0, skipped: 0,
      blocked: 0, duplicates: 0, phoneFixed: 0, noPhone: 0, noEmail: 0,
      dueToday: 0, overdue: 0, followUps: 0, today: today || ''
    };
    var now = today || '';
    for (var i = 0; i < contacts.length; i++) {
      var c = contacts[i];
      if (c.status === 'queued') s.queued++;
      else if (c.status === 'sent') s.sent++;
      else if (c.status === 'replied') s.replied++;
      else if (c.status === 'skipped') s.skipped++;
      if (c.duplicateOf) s.duplicates++;
      if (c.phoneFixed) s.phoneFixed++;
      if (!c.phoneValid) s.noPhone++;
      if (!c.emailValid) s.noEmail++;
      if (!c.phoneValid && !c.emailValid) s.blocked++;
      if (c.followUp && c.status !== 'replied' && c.status !== 'skipped') {
        s.followUps++;
        if (now) {
          if (c.followUp === now) s.dueToday++;
          else if (c.followUp < now) s.overdue++;
        }
      }
    }
    var reachable = s.total - s.blocked;
    s.repliedRate = reachable > 0 ? Math.round((s.replied / reachable) * 1000) / 10 : 0;
    s.ready = s.total - s.blocked;
    return s;
  }

  function csvCell(value) {
    var s = value == null ? '' : String(value);
    if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function exportCSV(contacts) {
    var headers = ['name', 'company', 'phone', 'phone_original', 'country', 'email',
      'status', 'follow_up', 'sent_at', 'memo', 'duplicate_of'];
    var lines = [headers.join(',')];
    for (var i = 0; i < contacts.length; i++) {
      var c = contacts[i];
      lines.push([
        csvCell(c.name), csvCell(c.company), csvCell(c.phone), csvCell(c.phoneRaw),
        csvCell(c.phoneCountry), csvCell(c.email), csvCell(c.status), csvCell(c.followUp),
        csvCell(c.sentAt), csvCell(c.memo), csvCell(c.duplicateOf)
      ].join(','));
    }
    return lines.join('\r\n') + '\r\n';
  }

  function backupJSON(campaign) {
    return JSON.stringify({
      format: 'local-outreach-queue/backup',
      version: VERSION,
      exportedAt: '',
      campaign: campaign
    }, null, 2);
  }

  function followUpReport(contacts, opts) {
    var options = opts || {};
    var today = options.today || '';
    var title = options.campaign || 'Campaign';
    var s = summarize(contacts, today);
    var out = [];
    out.push('# Follow-up report — ' + title);
    out.push('');
    if (today) out.push('As of ' + today + '.');
    out.push('');
    out.push('| | count |');
    out.push('| --- | --- |');
    out.push('| contacts | ' + s.total + ' |');
    out.push('| queued | ' + s.queued + ' |');
    out.push('| sent, no answer | ' + s.sent + ' |');
    out.push('| replied | ' + s.replied + ' (' + s.repliedRate + '% of reachable) |');
    out.push('| skipped | ' + s.skipped + ' |');
    out.push('| unreachable | ' + s.blocked + ' |');
    out.push('| follow-ups due today | ' + s.dueToday + ' |');
    out.push('| follow-ups overdue | ' + s.overdue + ' |');
    out.push('');
    var overdue = [], due = [], sent = [];
    for (var i = 0; i < contacts.length; i++) {
      var c = contacts[i];
      if (c.status === 'replied' || c.status === 'skipped') continue;
      if (c.followUp && today && c.followUp < today) overdue.push(c);
      else if (c.followUp && c.followUp === today) due.push(c);
      else if (c.status === 'sent') sent.push(c);
    }
    function line(c) {
      return '- ' + (c.name || '(no name)') + (c.company ? ' · ' + c.company : '') +
        ' — ' + (c.phone || c.email || 'no contact') +
        (c.followUp ? ' · follow-up ' + c.followUp : '') +
        (c.memo ? ' · ' + c.memo : '');
    }
    if (overdue.length) { out.push('## Overdue'); out.push(''); overdue.forEach(function (c) { out.push(line(c)); }); out.push(''); }
    if (due.length) { out.push('## Due today'); out.push(''); due.forEach(function (c) { out.push(line(c)); }); out.push(''); }
    if (sent.length) { out.push('## Sent, waiting for an answer'); out.push(''); sent.forEach(function (c) { out.push(line(c)); }); out.push(''); }
    return out.join('\n');
  }

  /* ---------- samples ---------- */

  var SAMPLE_CSV = [
    'Name,Company,Phone,Email,Last order,Memo',
    '김민지,민지네일 강남,010-2345-6789,minji@minjinaill.kr,2026-11-02,2월 예약 후 재방문 없음',
    'James Carter,Carter Roofing,+1 (415) 555-2671,james@carterroofing.com,2026-11-18,quote sent 3 weeks ago',
    '박서준,서준 커피로스터스,010 3456 7890,seojun@seojuncoffee.kr,2026-12-01,wholesale 5kg/month',
    'Aisha Rahman,Rahman Tailoring,+44 7911 123456,aisha@rahman-tailoring.co.uk,2026-10-22,wants a pickup service',
    '이하늘,하늘 플라워,82-10-4567-8901,,2026-11-29,wedding season regular',
    'Marco Rossi,Trattoria Rossi,+39 320 555 0199,marco@trattoriarossi.it,2026-09-14,asked for a wine list',
    '최유진,유진 필라테스,010.5678.9012,yujin@yujinpilates.kr,2026-12-08,"trial ended, no signup"',
    'Daniel Kim,Kim Dental,010-6789-0123,daniel@kimdental.com,2026-08-30,recall due in January',
    'Sophie Martin,Atelier Martin,+33 6 12 34 56 78,sophie@ateliermartin.fr,2026-12-05,asked about gift cards',
    '정도윤,도윤 베이커리,010-7890-1234,010-9999-8888,2026-11-11,email column has a phone number in it'
  ].join('\n');

  var SAMPLES = {
    customers: { label: '10 sample customers', text: SAMPLE_CSV, country: 'KR' }
  };

  return {
    VERSION: VERSION,
    FREE_ROW_LIMIT: FREE_ROW_LIMIT,
    STATUSES: STATUSES,
    STATUS_IDS: STATUS_IDS,
    COUNTRIES: COUNTRIES,
    FIELDS: FIELDS,
    FIELD_ALIASES: FIELD_ALIASES,
    SAMPLES: SAMPLES,
    detectDelimiter: detectDelimiter,
    parseCsvRows: parseCsvRows,
    parseCSV: parseCSV,
    parseJSON: parseJSON,
    parseAny: parseAny,
    detectMapping: detectMapping,
    countryOf: countryOf,
    normalizePhone: normalizePhone,
    normalizeEmail: normalizeEmail,
    normalizeRows: normalizeRows,
    rebuildIssues: rebuildIssues,
    matchStatus: matchStatus,
    isoDate: isoDate,
    renderTemplate: renderTemplate,
    knownVariables: knownVariables,
    splitName: splitName,
    waLink: waLink,
    mailLink: mailLink,
    summarize: summarize,
    exportCSV: exportCSV,
    backupJSON: backupJSON,
    followUpReport: followUpReport
  };
}));
