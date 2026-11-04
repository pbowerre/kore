export interface BookLevel {
    priceMinor: number;
    sizeMinor: number;
    qtyMilli?: number | null;
}
export interface BookSnapshotInput {
    id?: string;
    marketId?: string;
    side?: string | null;
    levels?: BookLevel[];
    bids?: BookLevel[];
    asks?: BookLevel[];
    staleAfterMs?: number;
    checksum?: string | null;
    capturedAt: Date | string | number;
}
export type OrderSide = 'BUY' | 'SELL';
export interface SimulateFillOptions {
    feeBps?: number;
    now?: Date | string | number;
}
export interface ConsumedLevel {
    priceMinor: number;
    consumedNotionalMinor: number;
    qtyMilli: number;
}
export interface FillResult {
    filledNotionalMinor: number;
    filledQtyMilli: number;
    fillVwapMinor: number;
    slippageMinor: number;
    feeMinor: number;
    partial: boolean;
    levelsConsumed: ConsumedLevel[];
}
export declare class FillSimulator {
    static simulate(snapshot: BookSnapshotInput, side: OrderSide, requestedNotionalMinor: number, options?: SimulateFillOptions): FillResult;
}
