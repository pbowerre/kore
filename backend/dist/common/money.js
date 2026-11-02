"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.toMinor = toMinor;
exports.fromMinor = fromMinor;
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
//# sourceMappingURL=money.js.map