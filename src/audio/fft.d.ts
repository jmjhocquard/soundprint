/** The part of fft.js 4 used here. The package ships no types. */
declare module 'fft.js' {
  export default class FFT {
    constructor(size: number);
    createComplexArray(): number[];
    /** Complex in, complex out, interleaved. `out` and `data` must differ. */
    transform(out: number[] | Float64Array, data: ArrayLike<number>): void;
  }
}
