"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.toMinor = toMinor;
exports.fromMinor = fromMinor;
exports.toUsd = toUsd;
exports.fromUsd = fromUsd;
function toMinor(dollars) {
    if (!Number.isFinite(dollars)) {
        return 0;
    }
    return Math.round(dollars * 100);
}
function fromMinor(cents) {
    if (!Number.isFinite(cents)) {
        return 0;
    }
    return cents / 100;
}
function toUsd(dollars) {
    if (!Number.isFinite(dollars)) {
        return 0;
    }
    return Math.round(dollars);
}
function fromUsd(usd) {
    if (!Number.isFinite(usd)) {
        return 0;
    }
    return usd;
}
//# sourceMappingURL=money.js.map