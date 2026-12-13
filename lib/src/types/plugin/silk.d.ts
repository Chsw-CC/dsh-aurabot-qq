type AudioInput = ArrayBufferView | ArrayBuffer;
export interface SilkAudioResult {
    data: Uint8Array;
    duration: number;
}
export interface SilkService {
    encode(input: AudioInput, sampleRate: number): Promise<SilkAudioResult>;
    decode(input: AudioInput, sampleRate: number): Promise<SilkAudioResult>;
    getDuration(data: AudioInput, frameMs?: number): number;
    isSilk(data: AudioInput): boolean;
    isWav(data: AudioInput): boolean;
    getWavFileInfo(data: AudioInput): {
        chunkInfo: {
            chunkId: string;
            dataOffset: number;
            dataLength: number;
        }[];
        fmt: {
            formatCode: number;
            numberOfChannels: number;
            sampleRate: number;
            bytesPerSec: number;
            bytesPerFrame: number;
            bitsPerSample: number;
        };
    };
    transfer(absolutePath: string): Promise<string>;
}
export {};
