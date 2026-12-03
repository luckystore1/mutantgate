"use strict";
/**
 * Shared types for MutantGate.
 *
 * A "span" is an inclusive range of lines in the *new* version of a file, as
 * produced by `git diff -U0`. MutantGate only scores mutants whose source
 * location lies completely inside one of these spans.
 */
Object.defineProperty(exports, "__esModule", { value: true });
