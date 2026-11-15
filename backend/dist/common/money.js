"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.INT32_MIN = exports.INT32_MAX = void 0;
exports.toMinor = toMinor;
exports.fromMinor = fromMinor;
exports.toUsd = toUsd;
exports.fromUsd = fromUsd;
exports.toMillis = toMillis;
exports.fromMillis = fromMillis;
exports.calculateSizeMinor = calculateSizeMinor;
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
function toMillis(dollars) {
    if (!Number.isFinite(dollars)) {
        return 0;
    }
    return Math.round(dollars * 1000);
}
function fromMillis(millis) {
    if (!Number.isFinite(millis)) {
        return 0;
    }
    return millis / 1000;
}
exports.INT32_MAX = 2147483647;
exports.INT32_MIN = -2147483648;
function calculateSizeMinor(qty, priceMillis) {
    if (!Number.isFinite(qty) || !Number.isFinite(priceMillis)) {
        return 0;
    }
    const bigQty = BigInt(Math.round(qty));
    const bigPrice = BigInt(Math.round(priceMillis));
    const product = bigQty * bigPrice;
    const rounded = product >= 0n ? (product + 5n) / 10n : (product - 5n) / 10n;
    if (rounded > BigInt(exports.INT32_MAX)) {
        return exports.INT32_MAX;
    }
    if (rounded < BigInt(exports.INT32_MIN)) {
        return exports.INT32_MIN;
    }
    return Number(rounded);
}
//# sourceMappingURL=money.js.map