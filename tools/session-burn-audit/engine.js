/*!
 * session-burn-audit engine v1.0.0
 * Dependency-free UMD (browser, QuickJS, Node). Reads Claude Code and Codex CLI
 * session .jsonl logs locally, dedupes response IDs, and prices six token-waste
 * patterns against the 2026-12-16 Anthropic / OpenAI list prices.
 *
 * Nothing here touches the network. There is no fetch, no XHR, no storage.
 */
(function (root) {
  'use strict';

  var VERSION = '1.0.0';
  var PRICE_DATE = '2026-12-16';

  // Thresholds (exported so the page and the tests agree on them).
  var RULES = {
    RETRY_MIN_ATTEMPTS: 3,
    RETRY_MIN_ERRORS: 2,
    HUGE_OUTPUT_CHARS: 8000,
    HUGE_OUTPUT_MIN_LATER_TURNS: 2,
    CONTEXT_LIMIT_TOKENS: 60000,
    CONTEXT_MIN_TURNS: 20,
    CONTEXT_MIN_EXCESS_TOKENS: 100000,
    SIMPLE_USER_CHARS: 300,
    SIMPLE_OUTPUT_TOKENS: 600,
    SIMPLE_TEXT_CHARS: 800,
    SIMPLE_INPUT_CHARS: 800,
    SIMPLE_MAX_CALLS: 2,
    PREMIUM_MIN_INPUT_USD_PER_MTOK: 4
  };

  // ---------------------------------------------------------------------------
  // Price snapshot: 2026-12-16 list prices, USD per 1M tokens.
  //   Anthropic: platform.claude.com/docs/en/about-claude/pricing
  //   OpenAI:    developers.openai.com/api/docs/pricing
  // ---------------------------------------------------------------------------
  var PRICE_TABLE = [
    { key: 'claude-fable-5.2', family: 'anthropic', label: 'Claude Fable 5.2', 'in': 8, out: 40, cacheRead: 0.20, cacheWrite: 10 },
    { key: 'claude-opus-5.5', family: 'anthropic', label: 'Claude Opus 5.5', 'in': 4, out: 20, cacheRead: 0.20, cacheWrite: 5 },
    { key: 'claude-opus-5', family: 'anthropic', label: 'Claude Opus 5 / 4.5-4.8', 'in': 5, out: 25, cacheRead: 0.50, cacheWrite: 6.25 },
    { key: 'claude-opus-4.1', family: 'anthropic', label: 'Claude Opus 4.1 / 4', 'in': 15, out: 75, cacheRead: 1.50, cacheWrite: 18.75 },
    { key: 'claude-sonnet-5.5', family: 'anthropic', label: 'Claude Sonnet 5.5', 'in': 2, out: 10, cacheRead: 0.10, cacheWrite: 2.50 },
    { key: 'claude-sonnet-5', family: 'anthropic', label: 'Claude Sonnet 5', 'in': 2, out: 10, cacheRead: 0.20, cacheWrite: 2.50 },
    { key: 'claude-sonnet-4.x', family: 'anthropic', label: 'Claude Sonnet 4.6 / 4.5 / 4', 'in': 3, out: 15, cacheRead: 0.30, cacheWrite: 3.75 },
    { key: 'claude-haiku-5.5', family: 'anthropic', label: 'Claude Haiku 5.5', 'in': 0.10, out: 0.50, cacheRead: 0.01, cacheWrite: 0.125 },
    { key: 'claude-haiku-4.5', family: 'anthropic', label: 'Claude Haiku 4.5', 'in': 1, out: 5, cacheRead: 0.10, cacheWrite: 1.25 },
    { key: 'gpt-6.3-astra', family: 'openai', label: 'GPT-6.3 Astra', 'in': 8, out: 40, cacheRead: 0.40, cacheWrite: 8 },
    { key: 'gpt-6.2-sol', family: 'openai', label: 'GPT-6.2 Sol', 'in': 2, out: 10, cacheRead: 0.10, cacheWrite: 2 },
    { key: 'gpt-6.1-terra', family: 'openai', label: 'GPT-6.1 Terra', 'in': 1, out: 5, cacheRead: 0.05, cacheWrite: 1 },
    { key: 'gpt-6-luna', family: 'openai', label: 'GPT-6 Luna', 'in': 0.10, out: 0.50, cacheRead: 0.01, cacheWrite: 0.10 },
    { key: 'gpt-5.5', family: 'openai', label: 'GPT-5.5', 'in': 5, out: 30, cacheRead: 0.50, cacheWrite: 5 },
    { key: 'gpt-5.4', family: 'openai', label: 'GPT-5.4', 'in': 2.50, out: 15, cacheRead: 0.25, cacheWrite: 2.50 },
    { key: 'gpt-5.4-mini', family: 'openai', label: 'GPT-5.4 mini', 'in': 0.75, out: 4.50, cacheRead: 0.075, cacheWrite: 0.75 },
    { key: 'gpt-5.3-codex', family: 'openai', label: 'GPT-5.3 / 5.2 Codex', 'in': 1.75, out: 14, cacheRead: 0.175, cacheWrite: 1.75 },
    { key: 'gpt-5', family: 'openai', label: 'GPT-5 / GPT-5 Codex', 'in': 1.25, out: 10, cacheRead: 0.125, cacheWrite: 1.25 },
    { key: 'gpt-5-mini', family: 'openai', label: 'GPT-5 mini', 'in': 0.25, out: 2, cacheRead: 0.025, cacheWrite: 0.25 },
    { key: 'gpt-5-nano', family: 'openai', label: 'GPT-5 nano', 'in': 0.05, out: 0.40, cacheRead: 0.005, cacheWrite: 0.05 },
    { key: 'gpt-5-pro', family: 'openai', label: 'GPT-5 Pro', 'in': 15, out: 120, cacheRead: 1.50, cacheWrite: 15 }
  ];

  var RATE_BY_KEY = {};
  (function () {
    for (var i = 0; i < PRICE_TABLE.length; i++) RATE_BY_KEY[PRICE_TABLE[i].key] = PRICE_TABLE[i];
  })();

  function cloneRate(r, assumed) {
    return {
      key: r.key, family: r.family, label: r.label,
      'in': r['in'], out: r.out, cacheRead: r.cacheRead, cacheWrite: r.cacheWrite,
      assumed: !!assumed
    };
  }

  function rateByKey(key) { return cloneRate(RATE_BY_KEY[key], false); }

  // Map any model string seen in a log onto a price row.
  function ratesFor(model) {
    var m = String(model == null ? '' : model).toLowerCase().replace(/_/g, '-');
    if (!m) return cloneRate(RATE_BY_KEY['claude-sonnet-4.x'], true);
    if (/fable/.test(m)) return rateByKey('claude-fable-5.2');
    if (/mythos/.test(m)) return rateByKey('claude-fable-5.2');
    if (/opus/.test(m)) {
      if (/opus[- ]?5\.5|opus-5-5/.test(m)) return rateByKey('claude-opus-5.5');
      if (/opus[- ]?4[\.-]?1|opus-4-2025|claude-3-opus|opus[- ]?4[\.-]?0(?!\d)/.test(m)) return rateByKey('claude-opus-4.1');
      return rateByKey('claude-opus-5');
    }
    if (/sonnet/.test(m)) {
      if (/sonnet[- ]?5\.5|sonnet-5-5/.test(m)) return rateByKey('claude-sonnet-5.5');
      if (/sonnet[- ]?5(?!\.\d)/.test(m)) return rateByKey('claude-sonnet-5');
      return rateByKey('claude-sonnet-4.x');
    }
    if (/haiku/.test(m)) {
      if (/haiku[- ]?5\.5|haiku-5-5/.test(m)) return rateByKey('claude-haiku-5.5');
      return rateByKey('claude-haiku-4.5');
    }
    if (/astra/.test(m)) return rateByKey('gpt-6.3-astra');
    if (/gpt[- ]?6\.2|\bsol\b/.test(m)) return rateByKey('gpt-6.2-sol');
    if (/gpt[- ]?6\.1|terra/.test(m)) return rateByKey('gpt-6.1-terra');
    if (/gpt[- ]?6.*luna|luna/.test(m)) return rateByKey('gpt-6-luna');
    if (/gpt[- ]?5\.5/.test(m)) return rateByKey('gpt-5.5');
    if (/gpt[- ]?5\.4[- ]?mini/.test(m)) return rateByKey('gpt-5.4-mini');
    if (/gpt[- ]?5\.4/.test(m)) return rateByKey('gpt-5.4');
    if (/gpt[- ]?5\.[23].*codex/.test(m)) return rateByKey('gpt-5.3-codex');
    if (/gpt[- ]?5[- ]?pro/.test(m)) return rateByKey('gpt-5-pro');
    if (/gpt[- ]?5.*mini|codex.*mini/.test(m)) return rateByKey('gpt-5-mini');
    if (/gpt[- ]?5[- ]?nano/.test(m)) return rateByKey('gpt-5-nano');
    if (/gpt[- ]?5|codex/.test(m)) return rateByKey('gpt-5');
    if (/^o[34]/.test(m)) return rateByKey('gpt-5');
    if (/claude/.test(m)) return cloneRate(RATE_BY_KEY['claude-sonnet-4.x'], true);
    if (/gpt|codex|openai/.test(m)) return cloneRate(RATE_BY_KEY['gpt-5'], true);
    return cloneRate(RATE_BY_KEY['claude-sonnet-4.x'], true);
  }

  function defaultRatesForFormat(format) {
    return format === 'codex' ? rateByKey('gpt-5') : rateByKey('claude-sonnet-4.x');
  }

  function costOfUsage(u, r) {
    if (!u) return 0;
    var input = Number(u.input) || 0;
    var cr = Number(u.cacheRead) || 0;
    var cw = Number(u.cacheWrite) || 0;
    var out = Number(u.output) || 0;
    return (input * r['in'] + cr * r.cacheRead + cw * r.cacheWrite + out * r.out) / 1000000;
  }

  function round6(x) { return Math.round((Number(x) || 0) * 1000000) / 1000000; }
  function round2(x) { return Math.round((Number(x) || 0) * 100) / 100; }

  // ---------------------------------------------------------------------------
  // Text helpers
  // ---------------------------------------------------------------------------
  function textOf(x) {
    if (x == null) return '';
    if (typeof x === 'string') return x;
    if (typeof x === 'number' || typeof x === 'boolean') return String(x);
    if (Array.isArray(x)) {
      var parts = [];
      for (var i = 0; i < x.length; i++) {
        var it = x[i];
        if (it == null) continue;
        if (typeof it === 'string') { parts.push(it); continue; }
        if (typeof it === 'object') {
          if (typeof it.text === 'string') { parts.push(it.text); continue; }
          if (it.type === 'input_text' || it.type === 'output_text') { parts.push(String(it.text || '')); continue; }
          if (it.content != null) { parts.push(textOf(it.content)); continue; }
          if (it.type === 'image') { parts.push('[image]'); continue; }
        }
      }
      return parts.join('\n');
    }
    if (typeof x === 'object') {
      if (typeof x.text === 'string') return x.text;
      if (x.content != null) return textOf(x.content);
      try { return JSON.stringify(x); } catch (e) { return String(x); }
    }
    return String(x);
  }

  function jsonLen(x) {
    if (x == null) return 0;
    if (typeof x === 'string') return x.length;
    try { return JSON.stringify(x).length; } catch (e) { return 0; }
  }

  function snippet(s, n) {
    s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    return s.length > n ? s.slice(0, n - 1) + '\u2026' : s;
  }

  function normalizeSpace(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }

  function canonicalJson(v) {
    if (v === null || typeof v !== 'object') return JSON.stringify(v);
    if (Array.isArray(v)) {
      var a = [];
      for (var i = 0; i < v.length; i++) a.push(canonicalJson(v[i]));
      return '[' + a.join(',') + ']';
    }
    var keys = Object.keys(v).sort();
    var parts = [];
    for (var k = 0; k < keys.length; k++) parts.push(JSON.stringify(keys[k]) + ':' + canonicalJson(v[keys[k]]));
    return '{' + parts.join(',') + '}';
  }

  function normToolName(name) {
    return String(name == null ? '' : name).toLowerCase().replace(/^functions\./, '');
  }

  function shellCommandOf(input) {
    if (input == null) return '';
    if (typeof input === 'string') return input;
    var c = input.command != null ? input.command : (input.cmd != null ? input.cmd : (input.commands != null ? input.commands : input.script));
    if (Array.isArray(c)) return c.join(' ');
    if (typeof c === 'string') return c;
    if (c && typeof c === 'object' && Array.isArray(c.argv)) return c.argv.join(' ');
    return '';
  }

  function callSignature(name, input) {
    var n = normToolName(name);
    var key;
    var inp = input;
    if (typeof inp === 'string') {
      key = inp;
    } else if (inp && typeof inp === 'object') {
      if (n === 'bash' || n === 'shell' || n === 'local_shell' || n === 'exec_command' || n === 'shell_command' || n === 'run_terminal_cmd' || n === 'terminal') {
        key = shellCommandOf(inp) || canonicalJson(inp);
      } else if (inp.file_path || inp.path || inp.filename || inp.file) {
        key = String(inp.file_path || inp.path || inp.filename || inp.file) +
          '|' + (inp.offset != null ? inp.offset : '') + '|' + (inp.limit != null ? inp.limit : '');
      } else {
        key = canonicalJson(inp);
      }
    } else {
      key = String(inp == null ? '' : inp);
    }
    return n + '::' + normalizeSpace(key).slice(0, 500);
  }

  function previewCall(call) {
    if (!call) return '';
    var inp = call.input;
    var n = normToolName(call.name);
    if (n === 'bash' || n === 'shell' || n === 'local_shell' || n === 'exec_command' || n === 'shell_command') {
      return snippet(shellCommandOf(inp) || jsonText(inp), 180);
    }
    if (inp && typeof inp === 'object') {
      var fp = inp.file_path || inp.path || inp.filename || inp.file;
      if (fp) return String(fp) + (inp.offset != null ? ' @' + inp.offset : '');
    }
    return snippet(typeof inp === 'string' ? inp : jsonText(inp), 180);
  }

  function jsonText(x) {
    try { return typeof x === 'string' ? x : JSON.stringify(x); } catch (e) { return String(x); }
  }

  function looksLikeError(text) {
    var s = String(text || '');
    if (!s) return false;
    if (/(^|\n)\s*(?:Error:|ERROR:|FATAL|FAIL\b|FAILED\b|Traceback \(most recent call last\)|panic:|npm ERR!|fatal:)/.test(s)) return true;
    if (/(?:^|\n)\s*(?:exit code|Exit code|Process exited with code|Command failed with exit code)\s*:?\s*[1-9]/.test(s)) return true;
    if (/"(?:exit_code|exitCode|status)"\s*:\s*[1-9]/.test(s)) return true;
    if (/\bExpected\b[\s\S]{0,120}\breceived\b/i.test(s)) return true;
    return false;
  }

  // ---------------------------------------------------------------------------
  // Record parsing (format-tolerant)
  // ---------------------------------------------------------------------------
  function parseRecords(text) {
    var raw = String(text == null ? '' : text).split(/\r?\n/);
    var records = [];
    var malformed = 0;
    for (var i = 0; i < raw.length; i++) {
      var ln = raw[i].trim();
      if (!ln) continue;
      var obj;
      try { obj = JSON.parse(ln); } catch (e) { malformed++; continue; }
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) { malformed++; continue; }
      records.push({ line: i + 1, obj: obj });
    }
    return { records: records, malformed: malformed };
  }

  function detectFormatRecords(records) {
    var claude = false, codex = false;
    for (var i = 0; i < records.length && i < 80; i++) {
      var o = records[i].obj;
      if (!o) continue;
      if (o.type === 'assistant' || o.type === 'user' || o.type === 'summary' || o.isCompactSummary === true) {
        if (o.message || o.sessionId || o.isCompactSummary) claude = true;
      }
      if (o.type === 'session_meta' || o.type === 'response_item' || o.type === 'event_msg' || o.type === 'turn_context') codex = true;
      if (o.type === 'assistant' && o.sessionId) claude = true;
    }
    if (claude && codex) return 'mixed';
    if (claude) return 'claude';
    if (codex) return 'codex';
    return 'unknown';
  }

  function newSession(id, format) {
    return {
      id: String(id == null || id === '' ? format + '-session' : id),
      format: format,
      lines: 0,
      turns: [],
      calls: [],
      results: [],
      userMessages: [],
      compacted: false,
      duplicateRecordsRemoved: 0,
      duplicates: [],
      msgGroups: {},
      msgGroupList: [],
      callById: {},
      msgSeen: {},
      callSeen: {},
      lastRates: null,
      model: null
    };
  }

  function parseClaude(records) {
    var sessions = [], map = {};
    var lastModelBySession = {};
    function getSession(sid) {
      var key = String(sid || 'claude-session');
      if (!map[key]) { map[key] = newSession(key, 'claude'); sessions.push(map[key]); }
      return map[key];
    }
    for (var i = 0; i < records.length; i++) {
      var rec = records[i], o = rec.obj, t = o.type;
      if (t !== 'assistant' && t !== 'user' && t !== 'system' && t !== 'summary') continue;
      var isClaudeShape = (o.message && (o.sessionId || o.uuid || o.parentUuid || o.isSidechain !== undefined || (o.message && (o.message.role || o.message.content)))) || o.type === 'summary' || (t === 'system' && (o.sessionId || o.subtype || o.content));
      if (!isClaudeShape) continue;
      var sid = o.sessionId || o.session_id || 'claude-session';
      var s = getSession(sid);
      s.lines++;

      if (o.isCompactSummary === true) s.compacted = true;
      if (t === 'system') {
        var sysText = textOf(o.content) + ' ' + String(o.subtype || '') + ' ' + String(o.level || '');
        if (/compact/i.test(sysText)) s.compacted = true;
        continue;
      }
      if (t === 'summary') continue;

      if (t === 'assistant' && o.message) {
        var msg = o.message;
        var mi = msg.id || o.requestId || null;
        var gk = mi ? 'm:' + mi : 'l:' + rec.line + ':' + i;
        var group = s.msgGroups[gk];
        if (!group) {
          group = {
            key: gk, messageId: mi || null, lines: [], records: 0,
            text: '', toolCalls: {}, callIds: [], usageList: [], ts: o.timestamp || null,
            model: null
          };
          s.msgGroups[gk] = group;
          s.msgGroupList.push(group);
        }
        group.lines.push(rec.line);
        group.records++;
        if (msg.model) { group.model = msg.model; s.model = msg.model; lastModelBySession[sid] = msg.model; }
        if (typeof msg.content === 'string') {
          group.text += msg.content;
        } else if (Array.isArray(msg.content)) {
          for (var b = 0; b < msg.content.length; b++) {
            var block = msg.content[b];
            if (!block || typeof block !== 'object') continue;
            if (block.type === 'text') {
              group.text += String(block.text == null ? '' : block.text);
            } else if (block.type === 'tool_use') {
              var cid = block.id || ('toolu_line' + rec.line + '_' + b);
              if (!group.toolCalls[cid]) {
                var call = {
                  session: s.id, line: rec.line, id: cid, name: block.name || 'unknown',
                  input: block.input == null ? {} : block.input, ts: o.timestamp || null
                };
                call.signature = callSignature(call.name, call.input);
                group.toolCalls[cid] = call;
                group.callIds.push(cid);
                s.calls.push(call);
                if (!s.callById[cid]) s.callById[cid] = call;
              }
            }
          }
        }
        if (msg.usage && typeof msg.usage === 'object') {
          group.usageList.push({
            line: rec.line,
            usage: {
              input: Number(msg.usage.input_tokens) || 0,
              cacheRead: Number(msg.usage.cache_read_input_tokens) || 0,
              cacheWrite: Number(msg.usage.cache_creation_input_tokens) || 0,
              output: Number(msg.usage.output_tokens) || 0
            },
            model: msg.model || null
          });
        }
        continue;
      }

      if (t === 'user') {
        var mc = o.message ? o.message.content : null;
        if (typeof mc === 'string') {
          if (mc.trim().indexOf('/compact') === 0) s.compacted = true;
          s.userMessages.push({ line: rec.line, text: mc, ts: o.timestamp || null });
        } else if (Array.isArray(mc)) {
          for (var j = 0; j < mc.length; j++) {
            var blk = mc[j];
            if (blk == null) continue;
            if (typeof blk === 'string') { s.userMessages.push({ line: rec.line, text: blk, ts: o.timestamp || null }); continue; }
            if (typeof blk !== 'object') continue;
            if (blk.type === 'text') {
              var ut = String(blk.text == null ? '' : blk.text);
              if (ut.trim().indexOf('/compact') === 0) s.compacted = true;
              s.userMessages.push({ line: rec.line, text: ut, ts: o.timestamp || null });
            } else if (blk.type === 'tool_result') {
              var resText = textOf(blk.content);
              var isErr = blk.is_error === true || !!(o.toolUseResult && o.toolUseResult.is_error === true);
              s.results.push({
                session: s.id, line: rec.line, toolUseId: blk.tool_use_id || null,
                isError: isErr, text: resText, chars: resText.length, ts: o.timestamp || null
              });
            }
          }
        }
        continue;
      }
    }

    // Materialise assistant groups into turns, deduping by response ID.
    for (var si = 0; si < sessions.length; si++) {
      var se = sessions[si];
      var lastUser = '';
      var userIdx = 0;
      var umsgs = se.userMessages.slice().sort(function (a, b) { return a.line - b.line; });
      var groups = se.msgGroupList.slice().sort(function (a, b) { return a.lines[0] - b.lines[0]; });
      for (var gi = 0; gi < groups.length; gi++) {
        var g = groups[gi];
        var gLine = g.lines[0];
        while (userIdx < umsgs.length && umsgs[userIdx].line < gLine) { lastUser = umsgs[userIdx].text; userIdx++; }
        var chosen = null, chosenScore = -1, sumScore = 0;
        for (var ui = 0; ui < g.usageList.length; ui++) {
          var u = g.usageList[ui].usage;
          var score = u.input + u.cacheRead + u.cacheWrite + u.output;
          sumScore += score;
          if (score > chosenScore) { chosenScore = score; chosen = g.usageList[ui]; }
        }
        var model = g.model || se.model || 'claude-sonnet-4.5';
        var rates = ratesFor(model);
        var usage = chosen ? chosen.usage : { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 };
        var promptTokens = usage.input + usage.cacheRead + usage.cacheWrite;
        var costUsd = costOfUsage(usage, rates);
        var turn = {
          sessionId: se.id, line: gLine, model: model, ratesKey: rates.key,
          messageId: g.messageId, usage: usage,
          promptTokens: promptTokens, outputTokens: usage.output,
          totalTokens: promptTokens + usage.output, costUsd: costUsd,
          textLen: g.text.length, callRefs: [], userTextLen: lastUser.length,
          userPreview: snippet(lastUser, 160), ts: g.ts,
          duplicateLines: g.records
        };
        for (var ci = 0; ci < g.callIds.length; ci++) {
          var c = g.toolCalls[g.callIds[ci]];
          if (c) { turn.callRefs.push(c); c.turnRef = turn; }
        }
        se.turns.push(turn);

        // Duplicate response IDs: several JSONL rows for one message.id.
        if (g.messageId && g.records > 1) {
          se.duplicateRecordsRemoved += g.records - 1;
          var dupUsage = { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 };
          var extra = g.usageList.length - 1;
          if (extra > 0) {
            // Every usage row after the chosen one would be summed by a naive total.
            for (var uj = 0; uj < g.usageList.length; uj++) {
              if (g.usageList[uj] === chosen) continue;
              var uu = g.usageList[uj].usage;
              dupUsage.input += uu.input; dupUsage.cacheRead += uu.cacheRead;
              dupUsage.cacheWrite += uu.cacheWrite; dupUsage.output += uu.output;
            }
          }
          var avoided = extra > 0 ? costOfUsage(dupUsage, rates) : 0;
          se.duplicates.push({
            session: se.id, messageId: g.messageId, line: gLine, records: g.records,
            usageRows: g.usageList.length, avoidedUsd: avoided
          });
        }
      }
      se.turns.sort(function (a, b) { return a.line - b.line; });
      for (var ti = 0; ti < se.turns.length; ti++) {
        se.turns[ti].index = ti;
        var refs = se.turns[ti].callRefs;
        for (var ri = 0; ri < refs.length; ri++) refs[ri].turnIndex = ti;
        se.lastRates = ratesFor(se.turns[ti].model);
      }
      for (var lc = 0; lc < se.calls.length; lc++) {
        if (se.calls[lc].turnIndex === undefined) se.calls[lc].turnIndex = -1;
      }
    }
    return sessions;
  }

  function parseArgsObject(a) {
    if (a == null) return {};
    if (typeof a === 'object') return a;
    if (typeof a === 'string') {
      var s = a.trim();
      if (!s) return {};
      try { var v = JSON.parse(s); return v && typeof v === 'object' ? v : { value: v }; } catch (e) { return { raw: s }; }
    }
    return { value: a };
  }

  function parseCodex(records) {
    var sessions = [];
    var cur = null;
    var curModel = 'gpt-5-codex';
    var pendingCalls = [];
    var pendingText = '';
    var lastUser = '';
    var seenIds = {};

    function startSession(id) {
      cur = newSession(id || 'codex-session', 'codex');
      sessions.push(cur);
      seenIds = {};
      pendingCalls = [];
      pendingText = '';
      lastUser = '';
    }

    for (var i = 0; i < records.length; i++) {
      var rec = records[i], o = rec.obj, t = o.type, p = o.payload && typeof o.payload === 'object' ? o.payload : {};
      var isCodex = (t === 'session_meta' || t === 'response_item' || t === 'event_msg' || t === 'turn_context');
      if (!isCodex) continue;

      if (t === 'session_meta') {
        var sid = p.id || ('codex-' + (sessions.length + 1));
        if (!cur || (cur.id !== sid && cur.lines > 0)) startSession(sid);
        cur.lines++;
        if (p.model) { curModel = p.model; cur.model = p.model; }
        continue;
      }
      if (!cur) startSession('codex-session');
      cur.lines++;

      if (t === 'turn_context') {
        if (p.model) { curModel = p.model; cur.model = p.model; }
        continue;
      }

      if (t === 'response_item') {
        var pt = p.type;
        if (pt === 'message') {
          var mtext = textOf(p.content);
          if (p.role === 'user') {
            cur.userMessages.push({ line: rec.line, text: mtext, ts: o.timestamp || null });
            lastUser = mtext;
          } else if (p.role === 'assistant') {
            pendingText += mtext;
          }
          if (p.id) {
            if (cur.msgSeen[p.id]) {
              cur.duplicateRecordsRemoved++;
              cur.duplicates.push({ session: cur.id, messageId: p.id, line: rec.line, records: 2, usageRows: 0, avoidedUsd: 0 });
            } else cur.msgSeen[p.id] = true;
          }
          continue;
        }
        if (pt === 'function_call' || pt === 'custom_tool_call' || pt === 'local_shell_call') {
          var cid = p.call_id || p.id || ('call_' + rec.line);
          if (cur.callSeen[cid]) {
            cur.duplicateRecordsRemoved++;
            cur.duplicates.push({ session: cur.id, messageId: cid, line: rec.line, records: 2, usageRows: 0, avoidedUsd: 0 });
            continue;
          }
          cur.callSeen[cid] = true;
          var argInput = parseArgsObject(p.arguments != null ? p.arguments : (p.input != null ? p.input : (p.action != null ? p.action : {})));
          var cname = p.name || (pt === 'local_shell_call' ? 'local_shell' : (pt === 'custom_tool_call' ? 'custom_tool' : 'tool'));
          var call = { session: cur.id, line: rec.line, id: cid, name: cname, input: argInput, ts: o.timestamp || null };
          call.signature = callSignature(cname, argInput);
          cur.calls.push(call);
          cur.callById[cid] = call;
          pendingCalls.push(call);
          continue;
        }
        if (pt === 'function_call_output' || pt === 'custom_tool_call_output' || pt === 'local_shell_call_output') {
          var outTxt = textOf(p.output != null ? p.output : p.content);
          var oerr = p.is_error === true || looksLikeError(outTxt);
          cur.results.push({
            session: cur.id, line: rec.line, toolUseId: p.call_id || p.id || null,
            isError: oerr, text: outTxt, chars: outTxt.length, ts: o.timestamp || null
          });
          continue;
        }
        continue;
      }

      if (t === 'event_msg') {
        var pe = p.type;
        if (pe === 'token_count') {
          var info = p.info;
          if (!info || !info.last_token_usage) continue;
          var u = info.last_token_usage;
          var totalIn = Number(u.input_tokens) || 0;
          var cached = Number(u.cached_input_tokens) || 0;
          if (cached > totalIn) cached = totalIn;
          var out = Number(u.output_tokens) || 0;
          var usage = { input: Math.max(0, totalIn - cached), cacheRead: cached, cacheWrite: 0, output: out };
          var rates = ratesFor(curModel);
          var promptTokens = usage.input + usage.cacheRead + usage.cacheWrite;
          var turn = {
            sessionId: cur.id, line: rec.line, model: curModel, ratesKey: rates.key,
            messageId: p.event_id || null, usage: usage,
            promptTokens: promptTokens, outputTokens: out, totalTokens: promptTokens + out,
            costUsd: costOfUsage(usage, rates), textLen: pendingText.length,
            callRefs: pendingCalls.slice(), userTextLen: lastUser.length,
            userPreview: snippet(lastUser, 160), ts: o.timestamp || null
          };
          for (var ci = 0; ci < pendingCalls.length; ci++) pendingCalls[ci].turnRef = turn;
          cur.turns.push(turn);
          pendingCalls = [];
          pendingText = '';
          continue;
        }
        if (pe === 'user_message') {
          var ut = String(p.message != null ? p.message : (p.text != null ? p.text : ''));
          cur.userMessages.push({ line: rec.line, text: ut, ts: o.timestamp || null });
          lastUser = ut;
          continue;
        }
        if (pe === 'agent_message') {
          pendingText += String(p.message != null ? p.message : (p.text != null ? p.text : ''));
          continue;
        }
        continue;
      }
    }

    for (var si = 0; si < sessions.length; si++) {
      var se = sessions[si];
      se.turns.sort(function (a, b) { return a.line - b.line; });
      for (var ti = 0; ti < se.turns.length; ti++) {
        se.turns[ti].index = ti;
        var refs = se.turns[ti].callRefs;
        for (var ri = 0; ri < refs.length; ri++) refs[ri].turnIndex = ti;
        se.lastRates = ratesFor(se.turns[ti].model);
      }
      for (var cj = 0; cj < se.calls.length; cj++) {
        var cc = se.calls[cj];
        if (cc.turnIndex === undefined) {
          // A call without a closing token_count belongs to the latest turn before it.
          var idx = -1;
          for (var tj = 0; tj < se.turns.length; tj++) {
            if (se.turns[tj].line <= cc.line) idx = tj; else break;
          }
          cc.turnIndex = idx;
          if (idx >= 0) se.turns[idx].callRefs.push(cc);
        }
      }
    }
    return sessions;
  }

  function linkResults(sessions) {
    for (var si = 0; si < sessions.length; si++) {
      var s = sessions[si];
      for (var ri = 0; ri < s.results.length; ri++) {
        var r = s.results[ri];
        var call = r.toolUseId != null ? s.callById[r.toolUseId] : null;
        if (call) {
          call.result = r;
          r.callName = call.name;
          r.callSignature = call.signature;
          r.turnIndex = call.turnIndex;
        } else {
          r.callName = '';
        }
      }
      for (var ci = 0; ci < s.calls.length; ci++) {
        var c = s.calls[ci];
        if (c.result === undefined) c.result = null;
        if (c.turnIndex === undefined) c.turnIndex = -1;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // File-operation classification for SB002
  // ---------------------------------------------------------------------------
  function cleanPath(p) {
    p = String(p == null ? '' : p).trim();
    if ((p.charAt(0) === '"' && p.charAt(p.length - 1) === '"') || (p.charAt(0) === "'" && p.charAt(p.length - 1) === "'")) {
      p = p.slice(1, -1);
    }
    if (p.indexOf('./') === 0) p = p.slice(2);
    return p;
  }

  function classifyShell(cmd) {
    var c = String(cmd || '').trim();
    if (!c) return { type: 'none', keys: [], paths: [] };
    // edits first
    if (/(^|\s|&&\s*)sed\s+-i\b/.test(c) || /(^|\s)(tee|apply_patch)\b/.test(c) || /(^|[^2])>\s*[^&]/.test(c) || /\bgit\s+apply\b/.test(c)) {
      var ep = [];
      var m;
      var reUpdate = /\*\*\* (?:Update|Add|Delete) File:\s*([^\n\\"]+)/g;
      while ((m = reUpdate.exec(c)) !== null) ep.push(cleanPath(m[1]));
      var reRedir = /(?:>|tee\s+)\s*([^\s;|&<>]+)/g;
      while ((m = reRedir.exec(c)) !== null) ep.push(cleanPath(m[1]));
      if (/sed\s+-i/.test(c)) {
        var toks = c.replace(/["']/g, '').split(/\s+/);
        for (var i = toks.length - 1; i >= 1; i--) {
          if (!/^-/.test(toks[i]) && !/^(sed|s\/)/.test(toks[i])) { ep.push(cleanPath(toks[i])); break; }
        }
      }
      if (ep.length) return { type: 'edit', keys: ep, paths: ep };
    }
    var readMatch = /(?:^|\s|&&\s*)(?:cat|bat|head|tail|nl|less|more|sed\s+-n(?:\s+\S+)?)\s+([^\n;|&]+)/.exec(c);
    if (readMatch) {
      var toks2 = readMatch[1].replace(/["']/g, '').trim().split(/\s+/);
      var fileTok = '';
      for (var j = toks2.length - 1; j >= 0; j--) {
        var tk = toks2[j];
        if (!tk || /^-/.test(tk) || /^[\d,]+p?$/.test(tk)) continue;
        fileTok = tk; break;
      }
      if (fileTok && /[\/.]/.test(fileTok) && !/^\d+$/.test(fileTok)) {
        var cp = cleanPath(fileTok);
        return { type: 'read', keys: [cp], paths: [cp] };
      }
    }
    return { type: 'none', keys: [], paths: [] };
  }

  function classifyFileOp(call) {
    var n = normToolName(call.name);
    var inp = call.input && typeof call.input === 'object' ? call.input : {};
    if (n === 'read' || n === 'read_file' || n === 'view' || n === 'view_image' || n === 'open_file' || n === 'notebookread') {
      var p = inp.file_path || inp.path || inp.filename || inp.file;
      if (p) {
        var cpRead = cleanPath(p);
        var offR = inp.offset != null ? inp.offset : '';
        var limR = inp.limit != null ? inp.limit : '';
        var key = (offR !== '' || limR !== '') ? cpRead + '|' + offR + '|' + limR : cpRead;
        return { type: 'read', keys: [key], paths: [cpRead] };
      }
      return { type: 'none', keys: [], paths: [] };
    }
    if (n === 'edit' || n === 'multiedit' || n === 'write' || n === 'notebookedit' || n === 'edit_file' || n === 'write_file' || n === 'str_replace_editor' || n === 'create_file') {
      var paths = [];
      if (inp.file_path) paths.push(cleanPath(inp.file_path));
      if (inp.path) paths.push(cleanPath(inp.path));
      if (Array.isArray(inp.edits)) {
        for (var i = 0; i < inp.edits.length; i++) if (inp.edits[i] && inp.edits[i].file_path) paths.push(cleanPath(inp.edits[i].file_path));
      }
      if (!paths.length && inp.notebook_path) paths.push(cleanPath(inp.notebook_path));
      return { type: 'edit', keys: paths, paths: paths };
    }
    if (n === 'apply_patch' || n === 'patch' || n === 'applypatch') {
      var txt = typeof call.input === 'string' ? call.input : jsonText(call.input);
      var ps = [], m;
      var re = /\*\*\* (?:Update|Add|Delete) File:\s*([^\n\\"]+)/g;
      while ((m = re.exec(txt)) !== null) ps.push(cleanPath(m[1]));
      return ps.length ? { type: 'edit', keys: ps, paths: ps } : { type: 'none', keys: [], paths: [] };
    }
    if (n === 'bash' || n === 'shell' || n === 'local_shell' || n === 'exec_command' || n === 'shell_command' || n === 'run_terminal_cmd' || n === 'terminal') {
      return classifyShell(shellCommandOf(inp));
    }
    return { type: 'none', keys: [], paths: [] };
  }

  // ---------------------------------------------------------------------------
  // Detectors — each returns { count, wastedUsd, wastedTokens, avoidedUsd, evidence }
  // ---------------------------------------------------------------------------
  function detectRetryLoop(sessions) {
    var evidence = [], count = 0, wastedUsd = 0, wastedTokens = 0, callsInLoops = 0;
    for (var si = 0; si < sessions.length; si++) {
      var s = sessions[si];
      var groups = {}, order = [];
      for (var ci = 0; ci < s.calls.length; ci++) {
        var c = s.calls[ci];
        var k = c.signature;
        if (!groups[k]) { groups[k] = []; order.push(k); }
        groups[k].push(c);
      }
      for (var oi = 0; oi < order.length; oi++) {
        var g = groups[order[oi]];
        if (g.length < RULES.RETRY_MIN_ATTEMPTS) continue;
        var errs = 0;
        for (var ei = 0; ei < g.length; ei++) if (g[ei].result && g[ei].result.isError) errs++;
        if (errs < RULES.RETRY_MIN_ERRORS) continue;
        var wUsd = 0, wTok = 0;
        for (var wi = 1; wi < g.length; wi++) {
          var call = g[wi];
          var turn = call.turnIndex >= 0 ? s.turns[call.turnIndex] : null;
          if (turn && turn.costUsd > 0) {
            wUsd += turn.costUsd; wTok += turn.totalTokens;
          } else {
            var rates = s.lastRates || defaultRatesForFormat(s.format);
            var est = Math.ceil((jsonLen(call.input) + (call.result ? call.result.chars : 0)) / 4) + 150;
            wUsd += est * rates['in'] / 1000000; wTok += est;
          }
        }
        count++; callsInLoops += g.length;
        wastedUsd += wUsd; wastedTokens += wTok;
        var lines = [];
        for (var li = 0; li < g.length; li++) lines.push(g[li].line);
        evidence.push({
          session: s.id, line: g[0].line, lines: lines, tool: g[0].name,
          command: previewCall(g[0]), attempts: g.length, errors: errs,
          wastedUsd: round6(wUsd), wastedTokens: Math.round(wTok),
          snippet: g[0].result ? snippet(g[0].result.text, 220) : ''
        });
      }
    }
    evidence.sort(function (a, b) { return b.wastedUsd - a.wastedUsd; });
    return { count: count, wastedUsd: round6(wastedUsd), wastedTokens: Math.round(wastedTokens), avoidedUsd: 0, callsInLoops: callsInLoops, evidence: evidence };
  }

  function detectDuplicateReads(sessions) {
    var evidence = [], count = 0, wastedUsd = 0, wastedTokens = 0;
    for (var si = 0; si < sessions.length; si++) {
      var s = sessions[si];
      var lastRead = {}, lastEdit = {};
      var files = {};
      for (var ci = 0; ci < s.calls.length; ci++) {
        var c = s.calls[ci];
        var op = classifyFileOp(c);
        if (op.type === 'edit') {
          for (var ep = 0; ep < op.paths.length; ep++) lastEdit[op.paths[ep]] = ci;
          continue;
        }
        if (op.type !== 'read') continue;
        for (var ki = 0; ki < op.keys.length; ki++) {
          var key = op.keys[ki];
          var display = op.paths[ki];
          var turn = c.turnIndex >= 0 ? s.turns[c.turnIndex] : null;
          var rates = turn ? ratesFor(turn.model) : (s.lastRates || defaultRatesForFormat(s.format));
          var f = files[key];
          if (!f) { f = files[key] = { file: display, reads: 0, duplicates: 0, tokens: 0, wastedUsd: 0, firstLine: c.line, lines: [] }; }
          f.reads++;
          var isDup = lastRead[key] !== undefined && (lastEdit[display] === undefined || lastRead[key] > lastEdit[display]);
          if (isDup) {
            var tokens = c.result && c.result.chars ? Math.ceil(c.result.chars / 4) : 1500;
            var cost = tokens * rates['in'] / 1000000;
            count++; wastedTokens += tokens; wastedUsd += cost;
            f.duplicates++; f.tokens += tokens; f.wastedUsd += cost; f.lines.push(c.line);
          }
          lastRead[key] = ci;
        }
      }
      for (var fk in files) {
        if (!Object.prototype.hasOwnProperty.call(files, fk)) continue;
        var ff = files[fk];
        if (ff.duplicates > 0) {
          evidence.push({
            session: s.id, file: ff.file, reads: ff.reads, duplicates: ff.duplicates,
            tokens: ff.tokens, wastedUsd: round6(ff.wastedUsd), line: ff.firstLine, lines: ff.lines
          });
        }
      }
    }
    evidence.sort(function (a, b) { return b.wastedUsd - a.wastedUsd; });
    return { count: count, wastedUsd: round6(wastedUsd), wastedTokens: Math.round(wastedTokens), avoidedUsd: 0, evidence: evidence };
  }

  function detectContextBloat(sessions) {
    var evidence = [], count = 0, wastedUsd = 0, wastedTokens = 0;
    for (var si = 0; si < sessions.length; si++) {
      var s = sessions[si];
      var turns = s.turns;
      if (turns.length < RULES.CONTEXT_MIN_TURNS) continue;
      var peak = 0;
      for (var pi = 0; pi < turns.length; pi++) if (turns[pi].promptTokens > peak) peak = turns[pi].promptTokens;
      if (peak < RULES.CONTEXT_LIMIT_TOKENS || s.compacted) continue;
      var excessTokens = 0, wUsd = 0, overTurns = 0;
      for (var ti = 0; ti < turns.length; ti++) {
        var t = turns[ti];
        var ex = t.promptTokens - RULES.CONTEXT_LIMIT_TOKENS;
        if (ex <= 0) continue;
        overTurns++;
        excessTokens += ex;
        var rates = ratesFor(t.model);
        var useCache = t.usage.cacheRead > 0 || rates.family === 'anthropic';
        var rate = useCache ? rates.cacheRead : rates['in'];
        wUsd += ex * rate / 1000000;
      }
      if (excessTokens < RULES.CONTEXT_MIN_EXCESS_TOKENS) continue;
      count++; wastedUsd += wUsd; wastedTokens += excessTokens;
      evidence.push({
        session: s.id, turns: turns.length, peakPrompt: peak, overTurns: overTurns,
        excessTokens: Math.round(excessTokens), wastedUsd: round6(wUsd), line: turns[0].line,
        firstLine: turns[0].line, lastLine: turns[turns.length - 1].line, compacted: false
      });
    }
    evidence.sort(function (a, b) { return b.wastedUsd - a.wastedUsd; });
    return { count: count, wastedUsd: round6(wastedUsd), wastedTokens: Math.round(wastedTokens), avoidedUsd: 0, evidence: evidence };
  }

  function detectHugeOutputs(sessions) {
    var evidence = [], count = 0, wastedUsd = 0, wastedTokens = 0;
    for (var si = 0; si < sessions.length; si++) {
      var s = sessions[si];
      for (var ri = 0; ri < s.results.length; ri++) {
        var r = s.results[ri];
        if (r.chars <= RULES.HUGE_OUTPUT_CHARS) continue;
        var later = 0;
        for (var ti = 0; ti < s.turns.length; ti++) if (s.turns[ti].line > r.line) later++;
        if (later < RULES.HUGE_OUTPUT_MIN_LATER_TURNS) continue;
        var tokens = Math.ceil(r.chars / 4);
        var rates = s.lastRates || defaultRatesForFormat(s.format);
        var call = r.toolUseId != null ? s.callById[r.toolUseId] : null;
        var turn = call && call.turnIndex >= 0 ? s.turns[call.turnIndex] : null;
        if (turn) rates = ratesFor(turn.model);
        var wUsd = tokens * later * rates.cacheRead / 1000000;
        count++; wastedUsd += wUsd; wastedTokens += tokens * later;
        var toolName = r.callName || (call ? call.name : 'tool_result');
        evidence.push({
          session: s.id, line: r.line, tool: toolName,
          mcp: /^mcp__/i.test(toolName), chars: r.chars, tokens: tokens,
          laterTurns: later, wastedUsd: round6(wUsd), wastedTokens: tokens * later,
          snippet: snippet(r.text, 180)
        });
      }
    }
    evidence.sort(function (a, b) { return b.wastedUsd - a.wastedUsd; });
    return { count: count, wastedUsd: round6(wastedUsd), wastedTokens: Math.round(wastedTokens), avoidedUsd: 0, evidence: evidence };
  }

  function detectOverProvisioned(sessions) {
    var evidence = [], count = 0, wastedUsd = 0, wastedTokens = 0;
    for (var si = 0; si < sessions.length; si++) {
      var s = sessions[si];
      for (var ti = 0; ti < s.turns.length; ti++) {
        var t = s.turns[ti];
        if (!t.costUsd) continue;
        var rates = ratesFor(t.model);
        if (rates['in'] < RULES.PREMIUM_MIN_INPUT_USD_PER_MTOK) continue;
        if (t.userTextLen > RULES.SIMPLE_USER_CHARS) continue;
        if (t.callRefs.length > RULES.SIMPLE_MAX_CALLS) continue;
        var inChars = 0;
        for (var ci = 0; ci < t.callRefs.length; ci++) inChars += jsonLen(t.callRefs[ci].input);
        if (inChars > RULES.SIMPLE_INPUT_CHARS) continue;
        if (t.outputTokens > RULES.SIMPLE_OUTPUT_TOKENS) continue;
        if (t.textLen > RULES.SIMPLE_TEXT_CHARS) continue;
        var altKey = rates.family === 'openai' ? 'gpt-6.1-terra' : 'claude-sonnet-5.5';
        var alt = rateByKey(altKey);
        var altCost = costOfUsage(t.usage, alt);
        var saving = t.costUsd - altCost;
        if (saving <= 0) continue;
        count++; wastedUsd += saving;
        wastedTokens += Math.round(t.totalTokens * (1 - Math.min(1, alt['in'] / rates['in'])));
        evidence.push({
          session: s.id, line: t.line, model: t.model, altModel: alt.label,
          actualCost: round6(t.costUsd), altCost: round6(altCost), saving: round6(saving),
          tokens: t.totalTokens, user: t.userPreview || ''
        });
      }
    }
    evidence.sort(function (a, b) { return b.saving - a.saving; });
    return { count: count, wastedUsd: round6(wastedUsd), wastedTokens: Math.round(wastedTokens), avoidedUsd: 0, evidence: evidence };
  }

  function detectDuplicateIds(sessions) {
    var evidence = [], removed = 0, avoided = 0;
    for (var si = 0; si < sessions.length; si++) {
      var s = sessions[si];
      for (var di = 0; di < s.duplicates.length; di++) {
        var d = s.duplicates[di];
        removed += Math.max(0, d.records - 1);
        avoided += d.avoidedUsd || 0;
        evidence.push({
          session: s.id, messageId: d.messageId, line: d.line, records: d.records,
          usageRows: d.usageRows, avoidedUsd: round6(d.avoidedUsd || 0)
        });
      }
    }
    evidence.sort(function (a, b) { return b.avoidedUsd - a.avoidedUsd; });
    return { count: removed, wastedUsd: 0, wastedTokens: 0, avoidedUsd: round6(avoided), evidence: evidence, duplicateRecords: removed };
  }

  // ---------------------------------------------------------------------------
  // Analyze
  // ---------------------------------------------------------------------------
  function analyze(text, options) {
    options = options || {};
    var parsed = parseRecords(text);
    var format = detectFormatRecords(parsed.records);
    var claudeSessions = parseClaude(parsed.records);
    var codexSessions = parseCodex(parsed.records);
    var sessions = claudeSessions.concat(codexSessions);
    linkResults(sessions);

    if (!claudeSessions.length && !codexSessions.length) format = 'unknown';
    else if (claudeSessions.length && codexSessions.length) format = 'mixed';
    else if (claudeSessions.length) format = 'claude';
    else format = 'codex';

    // Totals over deduped turns.
    var inputTokens = 0, cacheReadTokens = 0, cacheWriteTokens = 0, outputTokens = 0;
    var totalCostUsd = 0, turnsCount = 0, callsCount = 0;
    var modelMap = {}, modelOrder = [];
    var sessionSummaries = [];
    for (var si = 0; si < sessions.length; si++) {
      var s = sessions[si];
      var sCost = 0, sPeak = 0;
      var modelName = s.model || null;
      for (var ti = 0; ti < s.turns.length; ti++) {
        var t = s.turns[ti];
        turnsCount++;
        inputTokens += t.usage.input;
        cacheReadTokens += t.usage.cacheRead;
        cacheWriteTokens += t.usage.cacheWrite;
        outputTokens += t.usage.output;
        totalCostUsd += t.costUsd;
        sCost += t.costUsd;
        if (t.promptTokens > sPeak) sPeak = t.promptTokens;
        if (!modelName) modelName = t.model;
        var mk = ratesFor(t.model).key;
        if (!modelMap[mk]) {
          var rr = ratesFor(t.model);
          modelMap[mk] = { key: mk, label: rr.label, family: rr.family, turns: 0, tokens: 0, costUsd: 0 };
          modelOrder.push(mk);
        }
        modelMap[mk].turns++;
        modelMap[mk].tokens += t.totalTokens;
        modelMap[mk].costUsd += t.costUsd;
      }
      callsCount += s.calls.length;
      sessionSummaries.push({
        id: s.id, format: s.format, lines: s.lines, turns: s.turns.length,
        calls: s.calls.length, results: s.results.length, model: modelName || '',
        peakPrompt: sPeak, costUsd: round6(sCost), compacted: !!s.compacted
      });
    }
    var models = [];
    for (var mo = 0; mo < modelOrder.length; mo++) {
      var mm = modelMap[modelOrder[mo]];
      mm.costUsd = round6(mm.costUsd);
      models.push(mm);
    }
    models.sort(function (a, b) { return b.costUsd - a.costUsd; });

    // Run the six detectors.
    var d1 = detectRetryLoop(sessions);
    var d2 = detectDuplicateReads(sessions);
    var d3 = detectContextBloat(sessions);
    var d4 = detectHugeOutputs(sessions);
    var d5 = detectOverProvisioned(sessions);
    var d6 = detectDuplicateIds(sessions);

    var patterns = [
      buildPattern('SB001', 'critical', 'Retry loop', 'The same call retried after an error', d1, function (d) {
        return d.count + ' retry loop(s) — ' + d.callsInLoops + ' calls spent on ' + d.evidence.reduce(function (a, e) { return a + e.errors; }, 0) + ' failing retries';
      }, 'An agent that re-runs the exact same command after the exact same error is not learning — every retry re-sends the whole prompt and gets the same failure back. Two failures are enough to stop and change the input.',
        'Stop at the second identical failure: read the full error, change the command or file, or ask. In the $9 pack the PreToolUse hook denies the third identical failing call automatically.',
        function () { return 'Set a retry ceiling of 2 in CLAUDE.md / AGENTS.md and let a PreToolUse hook enforce it.'; }),
      buildPattern('SB002', 'warn', 'Duplicate Read', 'Same file read again with no edit in between', d2, function (d) {
        return d.count + ' redundant read(s) of ' + d.evidence.length + ' file(s)';
      }, 'The file is already in the context window. Reading it again when nothing changed adds the same bytes a second time and buys zero information.',
        'Read a file once per session and re-read only after an Edit or Write touched it. Use offset/limit to read a different slice.',
        function () { return 'Let the agent re-read only when an Edit/Write happened since the last Read.'; }),
      buildPattern('SB003', 'warn', 'Context bloat', 'Long session re-sends a huge prompt every turn', d3, function (d) {
        var tok = 0; for (var i = 0; i < d.evidence.length; i++) tok += d.evidence[i].excessTokens;
        return d.count + ' session(s) grew past 60k prompt tokens with no /compact — ' + tok.toLocaleString() + ' excess tokens re-sent';
      }, 'Every turn pays for the whole conversation again. Past ~60k tokens with no /compact, the new work is a small slice of what each request is billed on.',
        'Run /compact at 60k (or when a subtask finishes), start a new session per task, and push exploration into sub-agents.',
        function () { return 'Put a context cutoff rule in CLAUDE.md: at 60k tokens, compact before the next task.'; }),
      buildPattern('SB004', 'warn', 'Huge tool output', 'Oversized tool/MCP output stays in the context', d4, function (d) {
        var mcp = 0; for (var i = 0; i < d.evidence.length; i++) if (d.evidence[i].mcp) mcp++;
        return d.count + ' oversized tool result(s)' + (mcp ? ' (' + mcp + ' MCP)' : '') + ' carried through later turns';
      }, 'One 20k-char tool result is re-read on every following turn. A raw search or MCP payload that is never trimmed becomes a tax on the rest of the session.',
        'Pipe through head/tail or a max-count flag, ask MCP tools for fields only, and summarise large output before it enters context.',
        function () { return 'Add a tool-output ceiling (8k chars) to CLAUDE.md and trim MCP responses at the source.'; }),
      buildPattern('SB005', 'warn', 'Over-provisioned model', 'Premium model on a one-line turn', d5, function (d) {
        return d.count + ' simple turn(s) ran on a premium model';
      }, 'A short prompt and one small edit do not need the top-priced model. The same tokens on the mid-tier coding model cost a fraction.',
        'Keep the premium model for hard reasoning; use Sonnet 5.5 or GPT-6.1 Terra (and Haiku 5.5 / GPT-6 Luna for lookups) for routine edits and lookups.',
        function () { return 'Route routine edits to the mid-tier model and save the premium model for hard reasoning.'; }),
      buildPattern('SB006', 'info', 'Duplicate response IDs', 'Repeated assistant records with the same response ID', d6, function (d) {
        return d.count + ' duplicate record(s) removed before pricing — $' + d.avoidedUsd.toFixed(4) + ' of double-counted tokens excluded';
      }, 'Streamed or retried writes can store the same response ID more than once. Summing those rows double-counts tokens and inflates every total.',
        'Deduplicate by response ID before pricing — this audit already did. The avoided amount is what a naive sum would have over-reported.',
        function () { return 'Always dedupe by response ID before adding up token usage from a session log.'; })
    ];

    var wastedUsd = 0, wastedTokens = 0;
    for (var pi = 0; pi < patterns.length; pi++) {
      if (patterns[pi].id === 'SB006') continue;
      wastedUsd += patterns[pi].wastedUsd;
      wastedTokens += patterns[pi].wastedTokens;
    }
    wastedUsd = round6(wastedUsd);

    var findings = [];
    for (var fi = 0; fi < patterns.length; fi++) if (patterns[fi].triggered) findings.push(patterns[fi]);
    var rank = { critical: 0, warn: 1, info: 2 };
    findings.sort(function (a, b) {
      if (rank[a.severity] !== rank[b.severity]) return rank[a.severity] - rank[b.severity];
      return b.wastedUsd - a.wastedUsd;
    });

    var verdict = 'lean';
    var hasCritical = false;
    for (var ci = 0; ci < findings.length; ci++) if (findings[ci].severity === 'critical') hasCritical = true;
    if (wastedUsd >= 1 || hasCritical) verdict = 'burned';
    else if (wastedUsd > 0.0005) verdict = 'leaky';

    return {
      tool: 'session-burn-audit',
      version: VERSION,
      priceDate: PRICE_DATE,
      format: format,
      filename: options.filename || '',
      totals: {
        lines: parsed.records.length,
        malformedLines: parsed.malformed,
        sessions: sessions.length,
        turns: turnsCount,
        calls: callsCount,
        inputTokens: inputTokens,
        cacheReadTokens: cacheReadTokens,
        cacheWriteTokens: cacheWriteTokens,
        outputTokens: outputTokens,
        promptTokens: inputTokens + cacheReadTokens + cacheWriteTokens,
        totalTokens: inputTokens + cacheReadTokens + cacheWriteTokens + outputTokens,
        totalCostUsd: round6(totalCostUsd),
        wastedUsd: wastedUsd,
        wastedTokens: Math.round(wastedTokens),
        wastedShare: totalCostUsd > 0 ? round6(Math.min(1, wastedUsd / totalCostUsd)) : 0,
        duplicateRecordsRemoved: d6.count,
        doubleCountedUsdAvoided: d6.avoidedUsd,
        verifiedZeroUpload: true
      },
      verdict: verdict,
      models: models,
      patterns: patterns,
      findings: findings,
      sessions: sessionSummaries
    };
  }

  function buildPattern(id, severity, name, title, d, summaryFn, why, fix, fixShortFn) {
    var triggered = d.count > 0;
    return {
      id: id, severity: severity, name: name, title: title,
      triggered: triggered,
      count: d.count,
      wastedUsd: d.wastedUsd || 0,
      wastedTokens: d.wastedTokens || 0,
      avoidedUsd: d.avoidedUsd || 0,
      summary: triggered ? summaryFn(d) : 'No ' + name.toLowerCase() + ' detected',
      why: why,
      fix: fix,
      fixShort: fixShortFn(),
      evidence: d.evidence.slice(0, 12)
    };
  }

  // ---------------------------------------------------------------------------
  // Markdown report
  // ---------------------------------------------------------------------------
  function money(x) {
    x = Number(x) || 0;
    if (x === 0) return '$0.00';
    if (Math.abs(x) < 0.01) return '$' + x.toFixed(4);
    return '$' + x.toFixed(2);
  }

  function toMarkdown(result, opts) {
    opts = opts || {};
    var t = result.totals;
    var L = [];
    L.push('# session-burn-audit report');
    L.push('');
    if (opts.date) L.push('Generated: ' + opts.date);
    if (result.filename) L.push('Source: `' + result.filename + '`');
    L.push('Price snapshot: ' + result.priceDate + ' list prices (Anthropic / OpenAI), USD per 1M tokens.');
    L.push('Format: ' + result.format + ' · ' + t.sessions + ' session(s) · ' + t.turns + ' turn(s) · ' + t.lines + ' JSONL line(s)');
    L.push('');
    L.push('## Summary');
    L.push('');
    L.push('| Metric | Value |');
    L.push('| --- | --- |');
    L.push('| Total spend in log | ' + money(t.totalCostUsd) + ' |');
    L.push('| Estimated recoverable waste | ' + money(t.wastedUsd) + ' (' + Math.round(t.wastedShare * 1000) / 10 + '% of spend) |');
    L.push('| Prompt tokens | ' + t.promptTokens.toLocaleString() + ' |');
    L.push('| Output tokens | ' + t.outputTokens.toLocaleString() + ' |');
    L.push('| Duplicate response records removed | ' + t.duplicateRecordsRemoved + ' (' + money(t.doubleCountedUsdAvoided) + ' double count avoided) |');
    L.push('| Malformed lines skipped | ' + t.malformedLines + ' |');
    L.push('');
    L.push('## Patterns');
    L.push('');
    for (var i = 0; i < result.patterns.length; i++) {
      var p = result.patterns[i];
      L.push('### ' + p.id + ' · ' + p.name + ' [' + p.severity.toUpperCase() + ']' + (p.triggered ? '' : ' — clean'));
      L.push('');
      L.push('- ' + p.summary);
      if (p.id !== 'SB006') L.push('- Estimated waste: ' + money(p.wastedUsd) + ' · ' + p.wastedTokens.toLocaleString() + ' weighted tokens');
      else L.push('- Double-counted dollars avoided: ' + money(p.avoidedUsd));
      L.push('- Why: ' + p.why);
      L.push('- Fix: ' + p.fix);
      if (p.evidence && p.evidence.length) {
        L.push('- Evidence (top ' + Math.min(3, p.evidence.length) + '):');
        for (var e = 0; e < Math.min(3, p.evidence.length); e++) {
          var ev = p.evidence[e];
          var desc;
          if (p.id === 'SB001') desc = 'line ' + ev.line + ' · `' + ev.command + '` ×' + ev.attempts + ' (' + ev.errors + ' errors) · ' + money(ev.wastedUsd);
          else if (p.id === 'SB002') desc = '`' + ev.file + '` read ' + ev.reads + '× (' + ev.duplicates + ' redundant, lines ' + ev.lines.join(', ') + ') · ' + money(ev.wastedUsd);
          else if (p.id === 'SB003') desc = 'session ' + ev.session + ' · ' + ev.turns + ' turns · peak ' + ev.peakPrompt.toLocaleString() + ' tokens · excess ' + ev.excessTokens.toLocaleString() + ' · ' + money(ev.wastedUsd);
          else if (p.id === 'SB004') desc = 'line ' + ev.line + ' · ' + ev.tool + ' · ' + ev.chars.toLocaleString() + ' chars (~' + ev.tokens.toLocaleString() + ' tok) · ' + ev.laterTurns + ' later turns · ' + money(ev.wastedUsd);
          else if (p.id === 'SB005') desc = 'line ' + ev.line + ' · ' + ev.model + ' → ' + ev.altModel + ' · ' + money(ev.actualCost) + ' → ' + money(ev.altCost) + ' · saves ' + money(ev.saving);
          else desc = '`' + ev.messageId + '` ×' + ev.records + ' rows (line ' + ev.line + ') · ' + money(ev.avoidedUsd) + ' avoided';
          L.push('    - ' + desc);
        }
      }
      L.push('');
    }
    L.push('## Models in the log');
    L.push('');
    L.push('| Model | Turns | Tokens | Cost |');
    L.push('| --- | ---: | ---: | ---: |');
    for (var m = 0; m < result.models.length; m++) {
      var md = result.models[m];
      L.push('| ' + md.label + ' | ' + md.turns + ' | ' + md.tokens.toLocaleString() + ' | ' + money(md.costUsd) + ' |');
    }
    L.push('');
    L.push('## Method');
    L.push('');
    L.push('- Dedupe first: assistant records sharing one response ID are merged and their usage counted once.');
    L.push('- Tool output tokens are estimated as characters / 4. All dollar figures use 2026-12-16 list prices; your plan or discount changes the absolute dollars, not the ratios.');
    L.push('- Patterns overlap (a retry inside a bloated session is counted in both), so treat the total as an upper-bound estimate of recoverable spend.');
    L.push('- 100% local: session-burn-audit never uploads, sends or stores the log.');
    L.push('');
    L.push('Generated by session-burn-audit v' + result.version + ' — https://luckystore1.github.io/mutantgate/session-burn-audit/');
    return L.join('\n');
  }

  // ---------------------------------------------------------------------------
  // Samples
  // ---------------------------------------------------------------------------
  function bigText(n, seed) {
    var words = ['token', 'session', 'cache', 'retry', 'prompt', 'context', 'result', 'output', 'error', 'line', 'build', 'auth', 'refresh', 'expired', 'handler', 'route'];
    var out = [];
    var len = 0, i = 0;
    var sd = seed || 7;
    while (len < n) {
      sd = (sd * 1103515245 + 12345) & 0x7fffffff;
      var w = words[sd % words.length];
      var piece = w + ' ';
      out.push(piece);
      len += piece.length;
      i++;
    }
    return out.join('').slice(0, n);
  }

  function iso(baseMs, minutes) { return new Date(baseMs + minutes * 60000).toISOString(); }

  function pad2(n) { return n < 10 ? '0' + n : String(n); }

  function claudeSample() {
    var sid = '3f6c2f0e-6a1b-4c55-9e0a-1a2b3c4d5e6f';
    var cwd = '/Users/dev/acme-api';
    var t0 = Date.parse('2026-12-15T09:00:00.000Z');
    var out = [];
    var minute = 0;
    var uuidSeq = 0;
    var modelSonnet = 'claude-sonnet-4-5-20250929';
    var modelOpus = 'claude-opus-4-5-20251101';
    var lastUuid = null;

    function uuid() { uuidSeq++; return '00000000-0000-4000-8000-' + ('000000000000' + uuidSeq).slice(-12); }
    function base(type) {
      var u = uuid();
      var o = {
        parentUuid: lastUuid, isSidechain: false, userType: 'external', cwd: cwd,
        sessionId: sid, version: '2.0.30', gitBranch: 'fix/auth-refresh',
        type: type, uuid: u, timestamp: iso(t0, minute)
      };
      lastUuid = u;
      return o;
    }
    function push(o) { out.push(JSON.stringify(o)); }

    function userText(text) {
      minute += 1;
      var o = base('user');
      o.message = { role: 'user', content: text };
      push(o);
    }
    function toolResult(toolUseId, text, isError) {
      minute += 1;
      var o = base('user');
      var content = [{ type: 'tool_result', tool_use_id: toolUseId, content: text }];
      if (isError) content[0].is_error = true;
      o.message = { role: 'user', content: content };
      if (isError) o.toolUseResult = { is_error: true };
      push(o);
    }
    function usageFor(promptSize, i, output) {
      var cacheRead, cacheWrite, input;
      if (i === 0) { cacheRead = 0; input = 800; cacheWrite = Math.max(0, promptSize - input); }
      else { cacheRead = Math.round(promptSize * 0.85); input = Math.max(260, Math.round(promptSize * 0.05)); cacheWrite = Math.max(0, promptSize - cacheRead - input); }
      return {
        input_tokens: input,
        cache_creation_input_tokens: cacheWrite,
        cache_read_input_tokens: cacheRead,
        output_tokens: output
      };
    }
    var msgSeq = 0;
    function assistantSpec(spec, i) {
      // spec: {model, text, tools:[{name,input,result,isError,chars}], output, prompt, dup, ts}
      var msgId = 'msg_01' + ('000' + (++msgSeq)).slice(-3) + 'SbA' + i;
      var usage = usageFor(spec.prompt, i, spec.output);
      var blocks = [];
      if (spec.text) blocks.push({ type: 'text', text: spec.text });
      var toolIds = [];
      for (var ti = 0; ti < spec.tools.length; ti++) {
        var tid = 'toolu_01' + ('000' + msgSeq).slice(-3) + 'T' + i + '_' + ti;
        toolIds.push(tid);
        blocks.push({ type: 'tool_use', id: tid, name: spec.tools[ti].name, input: spec.tools[ti].input });
      }
      minute += 1;
      if (spec.dup && spec.tools.length > 0) {
        var lineA = base('assistant');
        lineA.message = { id: msgId, type: 'message', role: 'assistant', model: spec.model, content: [{ type: 'text', text: spec.text || 'Working on it.' }], usage: usage };
        lineA.requestId = 'req_01' + i + 'A';
        push(lineA);
        minute += 1;
        var lineB = base('assistant');
        lineB.message = { id: msgId, type: 'message', role: 'assistant', model: spec.model, content: blocks.filter(function (b) { return b.type === 'tool_use'; }), usage: usage };
        lineB.requestId = 'req_01' + i + 'B';
        push(lineB);
      } else {
        var line = base('assistant');
        line.message = { id: msgId, type: 'message', role: 'assistant', model: spec.model, content: blocks, usage: usage };
        line.requestId = 'req_01' + i;
        push(line);
      }
      for (var r = 0; r < spec.tools.length; r++) {
        var tl = spec.tools[r];
        var rtext = tl.result != null ? tl.result : (tl.chars ? bigText(tl.chars, 11 + i + r) : 'ok');
        toolResult(toolIds[r], rtext, !!tl.isError);
      }
    }

    var steps = [];
    var total = 28;
    function add(o) { steps.push(o); }
    function promptAt(i) { return Math.round(14000 + (150000 - 14000) * i / (total - 1)); }

    userText('Fix the failing auth tests in src/auth/session.ts');
    add({ model: modelSonnet, text: 'I will read the session module and the failing test first.', tools: [{ name: 'Read', input: { file_path: cwd + '/src/auth/session.ts' }, result: './' + bigText(2200, 3) }], output: 210, prompt: promptAt(0), dup: false });
    add({ model: modelSonnet, text: 'Running the failing test to see the error.', tools: [{ name: 'Bash', input: { command: 'npm test -- src/auth/session.test.ts', description: 'Run auth tests' }, result: 'FAIL src/auth/session.test.ts > refreshes an expired session\nAssertionError: Expected 401, received 200\n    at src/auth/session.test.ts:42:18\nTests: 1 failed, 13 passed, 14 total', isError: true }], output: 320, prompt: promptAt(1) });
    add({ model: modelSonnet, text: 'Let me try that test again.', tools: [{ name: 'Bash', input: { command: 'npm test -- src/auth/session.test.ts', description: 'Run auth tests' }, result: 'FAIL src/auth/session.test.ts > refreshes an expired session\nAssertionError: Expected 401, received 200\n    at src/auth/session.test.ts:42:18\nTests: 1 failed, 13 passed, 14 total', isError: true }], output: 110, prompt: promptAt(2) });
    add({ model: modelSonnet, text: 'Running it once more.', tools: [{ name: 'Bash', input: { command: 'npm test -- src/auth/session.test.ts', description: 'Run auth tests' }, result: 'FAIL src/auth/session.test.ts > refreshes an expired session\nAssertionError: Expected 401, received 200\n    at src/auth/session.test.ts:42:18\nTests: 1 failed, 13 passed, 14 total', isError: true }], output: 105, prompt: promptAt(3) });
    add({ model: modelSonnet, text: 'The third run passed after the cache warmed up.', tools: [{ name: 'Bash', input: { command: 'npm test -- src/auth/session.test.ts', description: 'Run auth tests' }, result: 'PASS src/auth/session.test.ts\nTests: 14 passed, 14 total\nTime: 2.41 s', isError: false }], output: 130, prompt: promptAt(4) });
    add({ model: modelSonnet, text: 'Checking the session module again.', tools: [{ name: 'Read', input: { file_path: cwd + '/src/auth/session.ts' }, result: bigText(2200, 4) }], output: 90, prompt: promptAt(5) });
    add({ model: modelSonnet, text: 'Let me re-read the session module to be sure.', tools: [{ name: 'Read', input: { file_path: cwd + '/src/auth/session.ts' }, result: bigText(2200, 5) }], output: 88, prompt: promptAt(6), dup: true });
    add({ model: modelSonnet, text: 'Patching the expiry check.', tools: [{ name: 'Edit', input: { file_path: cwd + '/src/auth/session.ts', old_string: 'if (!session.expiresAt) return next();', new_string: 'if (session.expiresAt && session.expiresAt < Date.now()) return res.status(401).end();' }, result: 'Applied 1 edit to src/auth/session.ts' }], output: 160, prompt: promptAt(7) });

    userText('Rename getSession to loadSession in src/auth/session.ts');
    add({ model: modelOpus, text: 'Renaming the helper.', tools: [{ name: 'Edit', input: { file_path: cwd + '/src/auth/session.ts', old_string: 'export function getSession(req) {', new_string: 'export function loadSession(req) {' }, result: 'Applied 1 edit to src/auth/session.ts' }], output: 170, prompt: promptAt(8), dup: true });

    userText('Show me what changed in session.ts');
    add({ model: modelSonnet, text: 'Reading the edited file.', tools: [{ name: 'Read', input: { file_path: cwd + '/src/auth/session.ts' }, result: bigText(2300, 6) }], output: 140, prompt: promptAt(9) });
    add({ model: modelSonnet, text: 'Searching GitHub for callers of loadSession.', tools: [{ name: 'mcp__github__search_code', input: { query: 'loadSession refresh token language:TypeScript' }, result: '{"total_count":1287,"incomplete_results":false,"items":[' + bigText(62000, 21) + ']}' }], output: 260, prompt: promptAt(10) });
    add({ model: modelSonnet, text: 'Reading the PR description for context.', tools: [{ name: 'mcp__github__get_issue', input: { owner: 'acme', repo: 'acme-api', issue_number: 412 }, result: '{"title":"Session refresh returns 200 on expiry","body":"' + bigText(12000, 22) + '"}' }], output: 210, prompt: promptAt(11) });

    userText('Fix the import order in src/auth/index.ts');
    add({ model: modelOpus, text: 'Sorting the imports.', tools: [{ name: 'Edit', input: { file_path: cwd + '/src/auth/index.ts', old_string: "import { getSession } from './session';", new_string: "import { loadSession } from './session';" }, result: 'Applied 1 edit to src/auth/index.ts' }], output: 150, prompt: promptAt(12), dup: true });

    add({ model: modelSonnet, text: 'Checking the lockfile size before trimming the build cache.', tools: [{ name: 'Bash', input: { command: 'cat package-lock.json', description: 'Inspect lockfile' }, result: bigText(20000, 23) }], output: 120, prompt: promptAt(13) });

    var simpleIdx = [15, 18, 21, 24];
    for (var i = 14; i < total; i++) {
      if (simpleIdx.indexOf(i) >= 0) {
        var prompts = ['Rename the test helper to makeSession', 'Remove the unused import in tests/auth.test.ts', 'Add a trailing newline to src/auth/index.ts', 'Update the test title to mention expiry'];
        userText(prompts[simpleIdx.indexOf(i)]);
        add({ model: modelOpus, text: 'Done.', tools: [{ name: 'Edit', input: { file_path: cwd + '/src/auth/index.ts', old_string: 'const x = 1;', new_string: 'const x = 1;\n' }, result: 'Applied 1 edit to src/auth/index.ts' }], output: 140, prompt: promptAt(i), dup: (i % 2 === 0) });
      } else if (i === 16) {
        add({ model: modelSonnet, text: 'Running the full auth suite after the rename.', tools: [{ name: 'Bash', input: { command: 'npm test -- src/auth', description: 'Run auth tests' }, result: 'PASS src/auth/session.test.ts\nPASS src/auth/index.test.ts\nTests: 22 passed, 22 total' }], output: 180, prompt: promptAt(i) });
      } else if (i === 20) {
        add({ model: modelSonnet, text: 'Checking the diff so far.', tools: [{ name: 'Bash', input: { command: 'git diff --stat', description: 'Diff stat' }, result: ' src/auth/session.ts | 18 ++++++++++++------\n src/auth/index.ts | 2 +-\n 2 files changed, 12 insertions(+), 8 deletions(-)' }], output: 150, prompt: promptAt(i), dup: true });
      } else {
        add({ model: modelSonnet, text: 'Reviewing the remaining test failures and tightening the assertions around the refresh path.', tools: [{ name: 'Grep', input: { pattern: 'getSession', path: 'src' }, result: 'src/auth/session.ts:14:export function loadSession(req) {\nsrc/auth/index.ts:3:import { loadSession } from \'./session\';' }], output: 240, prompt: promptAt(i) });
      }
    }

    for (var si = 0; si < steps.length; si++) assistantSpec(steps[si], si);
    return out.join('\n');
  }

  function codexSample() {
    var sid = '0199b1e2-7c3a-7a10-9d1f-2b3c4d5e6f70';
    var cwd = '/Users/dev/acme-api';
    var t0 = Date.parse('2026-12-15T13:00:00.000Z');
    var out = [];
    var minute = 0;
    var model = 'gpt-6.3-astra';

    function push(o) { out.push(JSON.stringify(o)); }
    function ts() { return iso(t0, minute); }
    function rec(type, payload) { minute += 1; return { timestamp: ts(), type: type, payload: payload }; }

    push(rec('session_meta', { id: sid, timestamp: ts(), cwd: cwd, originator: 'codex_cli_rs', cli_version: '0.48.0', instructions: null, git: { branch: 'fix/auth-refresh', commit_hash: 'a1b2c3d' } }));
    push(rec('turn_context', { cwd: cwd, approval_policy: 'on-request', model: model, effort: 'medium', summary: 'auto' }));

    var total = 22;
    function promptAt(i) { return Math.round(18000 + (138000 - 18000) * i / (total - 1)); }
    var callSeq = 0;

    function turn(i, spec) {
      if (spec.user) push(rec('response_item', { type: 'message', role: 'user', content: [{ type: 'input_text', text: spec.user }] }));
      if (spec.text) push(rec('response_item', { id: 'rs_' + pad2(i) + 'b', type: 'message', role: 'assistant', content: [{ type: 'output_text', text: spec.text }] }));
      for (var k = 0; k < (spec.tools || []).length; k++) {
        var tl = spec.tools[k];
        callSeq++;
        var cid = 'call_00' + pad2(callSeq);
        var args = tl.args != null ? tl.args : JSON.stringify({ command: ['bash', '-lc', tl.cmd] });
        push(rec('response_item', { id: 'fc_' + pad2(i) + '_' + k, type: 'function_call', name: tl.name || 'shell', arguments: args, call_id: cid }));
        if (tl.dupCall) {
          // A repeated write of the same call_id (duplicate response ID).
          push(rec('response_item', { id: 'fc_' + pad2(i) + '_' + k, type: 'function_call', name: tl.name || 'shell', arguments: args, call_id: cid }));
        }
        var resultText = tl.result != null ? tl.result : (tl.chars ? bigText(tl.chars, 31 + i + k) : '');
        push(rec('response_item', { type: 'function_call_output', call_id: cid, output: resultText }));
      }
      var prompt = promptAt(i);
      var cached = i === 0 ? 0 : Math.round(prompt * 0.82);
      var usage = {
        input_tokens: prompt, cached_input_tokens: cached, output_tokens: spec.output || 160,
        reasoning_output_tokens: 0, total_tokens: prompt + (spec.output || 160)
      };
      push(rec('event_msg', { type: 'token_count', info: { total_token_usage: usage, last_token_usage: usage, model_context_window: 1050000 }, rate_limits: null }));
    }

    var heavyOut = 760;
    var heavyText = bigText(1100, 51);
    turn(0, { user: 'Fix the failing auth tests in src/auth/session.ts', text: 'I will inspect the session module.', output: 190, tools: [{ cmd: 'cat src/auth/session.ts', result: bigText(2400, 41) }] });
    turn(1, { text: heavyText, output: heavyOut, tools: [{ cmd: 'npm test -- src/auth/session.test.ts', result: 'FAIL src/auth/session.test.ts > refreshes an expired session\nAssertionError: Expected 401, received 200\nTests: 1 failed, 13 passed, 14 total' }] });
    turn(2, { text: heavyText, output: heavyOut, tools: [{ cmd: 'npm test -- src/auth/session.test.ts', result: 'FAIL src/auth/session.test.ts > refreshes an expired session\nAssertionError: Expected 401, received 200\nTests: 1 failed, 13 passed, 14 total' }] });
    turn(3, { text: heavyText, output: heavyOut, tools: [{ cmd: 'npm test -- src/auth/session.test.ts', result: 'FAIL src/auth/session.test.ts > refreshes an expired session\nAssertionError: Expected 401, received 200\nTests: 1 failed, 13 passed, 14 total' }] });
    turn(4, { text: heavyText, output: heavyOut, tools: [{ cmd: 'npm test -- src/auth/session.test.ts', result: 'PASS src/auth/session.test.ts\nTests: 14 passed, 14 total' }] });
    turn(5, { text: heavyText, output: heavyOut, tools: [{ cmd: 'cat src/auth/session.ts', result: bigText(2400, 42) }] });
    turn(6, { text: heavyText, output: heavyOut, tools: [{ cmd: 'cat src/auth/session.ts', result: bigText(2400, 43), dupCall: true }] });
    turn(7, { text: heavyText, output: heavyOut, tools: [{ name: 'apply_patch', args: JSON.stringify({ patch: '*** Begin Patch\n*** Update File: src/auth/session.ts\n@@\n-  if (!session.expiresAt) return next();\n+  if (session.expiresAt && session.expiresAt < Date.now()) return res.status(401).end();\n*** End Patch' }), result: 'Success. Updated the following files:\nM src/auth/session.ts' }] });
    turn(8, { user: 'Rename getSession to loadSession in src/auth/session.ts', text: 'Renaming the helper.', output: 150, tools: [{ name: 'apply_patch', args: JSON.stringify({ patch: '*** Begin Patch\n*** Update File: src/auth/session.ts\n@@\n-export function getSession(req) {\n+export function loadSession(req) {\n*** End Patch' }), result: 'Success. Updated the following files:\nM src/auth/session.ts', dupCall: true }] });
    turn(9, { user: 'Search the repo for refresh token usage', text: bigText(1000, 52), output: heavyOut, tools: [{ cmd: 'rg -n "refreshToken" .', result: bigText(30000, 44) }] });
    turn(10, { text: heavyText, output: heavyOut, tools: [{ cmd: 'git diff --stat', result: ' src/auth/session.ts | 18 ++++++++++++------\n 1 file changed, 12 insertions(+), 6 deletions(-)', dupCall: true }] });
    turn(11, { user: 'Remove the unused import in tests/auth.test.ts', text: 'Done.', output: 140, tools: [{ name: 'apply_patch', args: JSON.stringify({ patch: '*** Begin Patch\n*** Update File: tests/auth.test.ts\n@@\n-import { getSession } from \'../src/auth/session\';\n+import { loadSession } from \'../src/auth/session\';\n*** End Patch' }), result: 'Success. Updated the following files:\nM tests/auth.test.ts' }] });
    for (var i = 12; i < total; i++) {
      if (i === 15 || i === 18 || i === 21) {
        turn(i, { user: 'Tidy the test title in tests/auth.test.ts', text: 'Updated.', output: 130, tools: [{ name: 'apply_patch', args: JSON.stringify({ patch: '*** Begin Patch\n*** Update File: tests/auth.test.ts\n@@\n-describe(\'session\', () => {\n+describe(\'session expiry\', () => {\n*** End Patch' }), result: 'Success. Updated the following files:\nM tests/auth.test.ts' }] });
      } else if (i === 16) {
        turn(i, { text: bigText(1000, 53), output: heavyOut, tools: [{ cmd: 'npm test -- src/auth', result: 'PASS src/auth/session.test.ts\nPASS src/auth/index.test.ts\nTests: 22 passed, 22 total' }] });
      } else {
        turn(i, { text: heavyText, output: heavyOut, tools: [{ cmd: 'git diff -- src/auth/session.ts | head -40', result: '@@ -12,7 +12,11 @@ export function loadSession(req) {\n-  if (!session.expiresAt) return next();\n+  if (session.expiresAt && session.expiresAt < Date.now()) return res.status(401).end();' }] });
      }
    }
    return out.join('\n');
  }

  var SAMPLES = {
    claude: { key: 'claude', label: 'Claude Code session', filename: 'claude-code-session.jsonl', build: claudeSample },
    codex: { key: 'codex', label: 'Codex CLI rollout', filename: 'codex-rollout.jsonl', build: codexSample }
  };

  function sampleText(kind) {
    var s = SAMPLES[kind] || SAMPLES.claude;
    return s.build();
  }

  var SessionBurnAudit = {
    VERSION: VERSION,
    PRICE_DATE: PRICE_DATE,
    RULES: RULES,
    PRICE_TABLE: PRICE_TABLE,
    ratesFor: ratesFor,
    analyze: analyze,
    toMarkdown: toMarkdown,
    sampleText: sampleText,
    sample: function (kind) { var s = SAMPLES[kind] || SAMPLES.claude; return { text: s.build(), filename: s.filename, label: s.label }; },
    SAMPLES: SAMPLES,
    _internal: { parseRecords: parseRecords, detectFormatRecords: detectFormatRecords, classifyFileOp: classifyFileOp, callSignature: callSignature, costOfUsage: costOfUsage, looksLikeError: looksLikeError }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = SessionBurnAudit;
  root.SessionBurnAudit = SessionBurnAudit;
})(typeof globalThis !== 'undefined' ? globalThis : this);
