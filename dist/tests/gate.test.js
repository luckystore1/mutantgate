"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = require("node:test");
const gate_1 = require("../src/gate");
function score(value, detected = 1, undetected = 1) {
    return {
        score: value,
        detected,
        undetected,
        total: detected + undetected,
        counts: { Killed: detected, Survived: undetected },
        survivors: [],
        scoredFiles: ['src/a.ts'],
        missingReportFiles: [],
    };
}
(0, node_test_1.test)('gate: at or above the threshold passes', () => {
    const gate = (0, gate_1.evaluateGate)(score(70), { threshold: 70, mode: 'block' });
    strict_1.default.equal(gate.passed, true);
    strict_1.default.equal(gate.exitCode, 0);
    strict_1.default.equal(gate.verdict, 'pass');
});
(0, node_test_1.test)('gate: below the threshold fails in block mode with exit 1', () => {
    const gate = (0, gate_1.evaluateGate)(score(33.3), { threshold: 70, mode: 'block' });
    strict_1.default.equal(gate.passed, false);
    strict_1.default.equal(gate.exitCode, 1);
    strict_1.default.equal(gate.verdict, 'weak');
    strict_1.default.match(gate.message, /33\.3%/);
});
(0, node_test_1.test)('gate: below the threshold warns in warning mode and exits 0', () => {
    const gate = (0, gate_1.evaluateGate)(score(10), { threshold: 70, mode: 'warning' });
    strict_1.default.equal(gate.passed, true);
    strict_1.default.equal(gate.exitCode, 0);
    strict_1.default.equal(gate.verdict, 'weak');
    strict_1.default.match(gate.message, /mode=warning/);
});
(0, node_test_1.test)('gate: no mutants passes by default', () => {
    const gate = (0, gate_1.evaluateGate)(null, { threshold: 70, mode: 'block' });
    strict_1.default.equal(gate.passed, true);
    strict_1.default.equal(gate.exitCode, 0);
    strict_1.default.equal(gate.verdict, 'no-mutants');
});
(0, node_test_1.test)('gate: no mutants fails when failOnNoMutants is set', () => {
    const gate = (0, gate_1.evaluateGate)(score(null, 0, 0), { threshold: 70, mode: 'block', failOnNoMutants: true });
    strict_1.default.equal(gate.passed, false);
    strict_1.default.equal(gate.exitCode, 1);
});
(0, node_test_1.test)('formatScore: one decimal, n/a for null', () => {
    strict_1.default.equal((0, gate_1.formatScore)(33.34), '33.3%');
    strict_1.default.equal((0, gate_1.formatScore)(100), '100.0%');
    strict_1.default.equal((0, gate_1.formatScore)(null), 'n/a');
});
