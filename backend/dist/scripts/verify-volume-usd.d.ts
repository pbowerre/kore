export interface VolumeMismatch {
    model: string;
    id: string;
    field: string;
    floatValue: number | null | undefined;
    usdValue: number | null | undefined;
    delta: number;
}
export interface VolumeVerifyReport {
    totalChecked: number;
    mismatchCount: number;
    mismatches: VolumeMismatch[];
}
export declare function runVerifyVolumeUsd(): Promise<VolumeVerifyReport>;
