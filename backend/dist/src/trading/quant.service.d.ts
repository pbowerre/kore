import { BookSnapshotInput } from './fill-simulator';
export declare class QuantService {
    computeEdge(modelProbability: number, snapshot: BookSnapshotInput, action: 'BUY_YES' | 'BUY_NO' | 'SELL_YES' | 'SELL_NO'): number;
}
