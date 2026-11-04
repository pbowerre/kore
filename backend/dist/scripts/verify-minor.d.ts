export interface VerificationMismatch {
    model: string;
    id: string;
    field: string;
    floatValue: number | null | undefined;
    minorValue: number | null | undefined;
    delta: number;
}
export interface VerificationReport {
    totalChecked: number;
    mismatchCount: number;
    mismatches: VerificationMismatch[];
}
export declare function runVerify(): Promise<VerificationReport>;
