"use strict";
/**
 * Small YAML subset parser, enough for `.mutantgate.yml`.
 *
 * Supported: nested mappings by indentation, block sequences, sequences of
 * mappings, inline arrays `[a, b]`, inline maps `{a: 1}`, quoted strings,
 * numbers, booleans, null, and `#` comments. Not supported: anchors, aliases,
 * multi-document streams, block scalars (`|`, `>`), flow arrays spanning lines.
 *
 * The point is not to be a YAML implementation: it is to read a 15 line config
 * file without adding a dependency to a build step that runs on every PR.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseYaml = parseYaml;
const errors_1 = require("./errors");
function yamlError(message, lineNo) {
    return new errors_1.MutantGateError('MG_E_CONFIG', `Invalid YAML at line ${lineNo}: ${message}`);
}
function stripComment(line) {
    let inSingle = false;
    let inDouble = false;
    for (let index = 0; index < line.length; index += 1) {
        const char = line[index];
        if (char === "'" && !inDouble)
            inSingle = !inSingle;
        else if (char === '"' && !inSingle) {
            if (line[index - 1] === '\\')
                continue;
            inDouble = !inDouble;
        }
        else if (char === '#' && !inSingle && !inDouble) {
            if (index === 0 || /\s/.test(line[index - 1]))
                return line.slice(0, index);
        }
    }
    return line;
}
function toLines(text) {
    const lines = [];
    text.split(/\r?\n/).forEach((raw, index) => {
        const withoutComment = stripComment(raw);
        if (!withoutComment.trim())
            return;
        const trimmed = withoutComment.replace(/\s+$/, '');
        if (trimmed.trim() === '---' || trimmed.trim() === '...')
            return;
        const match = /^(\s*)(.*)$/.exec(trimmed);
        const leading = match[1];
        if (leading.includes('\t'))
            throw yamlError('tabs are not allowed for indentation, use spaces', index + 1);
        lines.push({ indent: leading.length, content: match[2], lineNo: index + 1 });
    });
    return lines;
}
/** Finds the ":" that separates a key from its value, ignoring quoted text. */
function findKeySeparator(text) {
    let inSingle = false;
    let inDouble = false;
    for (let index = 0; index < text.length; index += 1) {
        const char = text[index];
        if (char === "'" && !inDouble)
            inSingle = !inSingle;
        else if (char === '"' && !inSingle)
            inDouble = !inDouble;
        else if (char === ':' && !inSingle && !inDouble) {
            if (index === text.length - 1 || /\s/.test(text[index + 1]))
                return index;
        }
    }
    return -1;
}
function unquote(text, lineNo) {
    if (text.length < 2 || text[0] !== text[text.length - 1])
        throw yamlError(`unterminated quoted string ${text}`, lineNo);
    const inner = text.slice(1, -1);
    if (text[0] === "'")
        return inner.replace(/''/g, "'");
    return inner.replace(/\\(["\\/nrt])/g, (_match, escape) => {
        switch (escape) {
            case 'n':
                return '\n';
            case 'r':
                return '\r';
            case 't':
                return '\t';
            default:
                return escape;
        }
    });
}
function splitTopLevel(text, separator) {
    const parts = [];
    let depth = 0;
    let inSingle = false;
    let inDouble = false;
    let current = '';
    for (const char of text) {
        if (char === "'" && !inDouble)
            inSingle = !inSingle;
        else if (char === '"' && !inSingle)
            inDouble = !inDouble;
        else if (!inSingle && !inDouble) {
            if (char === '[' || char === '{')
                depth += 1;
            else if (char === ']' || char === '}')
                depth -= 1;
        }
        if (char === separator && depth === 0 && !inSingle && !inDouble) {
            parts.push(current);
            current = '';
            continue;
        }
        current += char;
    }
    parts.push(current);
    return parts;
}
function parseScalar(text, lineNo) {
    const value = text.trim();
    if (value === '')
        return null;
    if ((value.startsWith("'") && value.endsWith("'")) || (value.startsWith('"') && value.endsWith('"'))) {
        return unquote(value, lineNo);
    }
    if (value.startsWith('[') && value.endsWith(']')) {
        const inner = value.slice(1, -1).trim();
        if (!inner)
            return [];
        return splitTopLevel(inner, ',').map((part) => parseScalar(part, lineNo));
    }
    if (value.startsWith('{') && value.endsWith('}')) {
        const inner = value.slice(1, -1).trim();
        const map = {};
        if (!inner)
            return map;
        for (const part of splitTopLevel(inner, ',')) {
            const separator = findKeySeparator(part);
            if (separator < 0)
                throw yamlError(`expected "key: value" in ${part.trim()}`, lineNo);
            const key = parseKey(part.slice(0, separator).trim(), lineNo);
            map[key] = parseScalar(part.slice(separator + 1), lineNo);
        }
        return map;
    }
    if (value === 'null' || value === '~')
        return null;
    if (value === 'true' || value === 'True' || value === 'TRUE')
        return true;
    if (value === 'false' || value === 'False' || value === 'FALSE')
        return false;
    if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value))
        return Number(value);
    return value;
}
function parseKey(text, lineNo) {
    if ((text.startsWith("'") && text.endsWith("'")) || (text.startsWith('"') && text.endsWith('"'))) {
        return unquote(text, lineNo);
    }
    return text;
}
function parseBlock(lines, index, indent) {
    if (index >= lines.length)
        return { value: null, next: index };
    const first = lines[index];
    if (first.content === '-' || first.content.startsWith('- '))
        return parseSequence(lines, index, indent);
    return parseMapping(lines, index, indent);
}
function parseMapping(lines, index, indent) {
    const map = {};
    let cursor = index;
    while (cursor < lines.length) {
        const line = lines[cursor];
        if (line.indent < indent)
            break;
        if (line.indent > indent)
            throw yamlError('unexpected indentation', line.lineNo);
        if (line.content === '-' || line.content.startsWith('- '))
            break;
        const separator = findKeySeparator(line.content);
        if (separator < 0)
            throw yamlError(`expected "key: value", got "${line.content}"`, line.lineNo);
        const key = parseKey(line.content.slice(0, separator).trim(), line.lineNo);
        const rest = line.content.slice(separator + 1).trim();
        cursor += 1;
        if (rest === '') {
            if (cursor < lines.length && lines[cursor].indent > indent) {
                const nested = parseBlock(lines, cursor, lines[cursor].indent);
                map[key] = nested.value;
                cursor = nested.next;
            }
            else {
                map[key] = null;
            }
        }
        else {
            map[key] = parseScalar(rest, line.lineNo);
            // Reject a following block for a scalar value: that is almost always a
            // indentation mistake, and silently dropping it hides config typos.
            if (cursor < lines.length && lines[cursor].indent > indent) {
                throw yamlError(`unexpected indented block under "${key}"`, lines[cursor].lineNo);
            }
        }
    }
    return { value: map, next: cursor };
}
function parseSequence(lines, index, indent) {
    const items = [];
    let cursor = index;
    while (cursor < lines.length) {
        const line = lines[cursor];
        if (line.indent !== indent)
            break;
        if (!(line.content === '-' || line.content.startsWith('- ')))
            break;
        const rest = line.content.slice(1).trim();
        cursor += 1;
        if (rest === '') {
            if (cursor < lines.length && lines[cursor].indent > indent) {
                const nested = parseBlock(lines, cursor, lines[cursor].indent);
                items.push(nested.value);
                cursor = nested.next;
            }
            else {
                items.push(null);
            }
            continue;
        }
        const separator = findKeySeparator(rest);
        if (separator >= 0) {
            const item = {};
            const key = parseKey(rest.slice(0, separator).trim(), line.lineNo);
            const valueText = rest.slice(separator + 1).trim();
            if (valueText === '') {
                if (cursor < lines.length && lines[cursor].indent > indent) {
                    const nested = parseBlock(lines, cursor, lines[cursor].indent);
                    item[key] = nested.value;
                    cursor = nested.next;
                }
                else {
                    item[key] = null;
                }
            }
            else {
                item[key] = parseScalar(valueText, line.lineNo);
            }
            if (cursor < lines.length && lines[cursor].indent > indent) {
                const continuation = parseMapping(lines, cursor, lines[cursor].indent);
                Object.assign(item, continuation.value);
                cursor = continuation.next;
            }
            items.push(item);
            continue;
        }
        items.push(parseScalar(rest, line.lineNo));
    }
    return { value: items, next: cursor };
}
function parseYaml(text) {
    const lines = toLines(text);
    if (lines.length === 0)
        return {};
    const { value, next } = parseBlock(lines, 0, lines[0].indent);
    if (next < lines.length)
        throw yamlError('could not parse the rest of the document', lines[next].lineNo);
    return value;
}
