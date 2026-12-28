// The sample copy skips the 3 MB HEIC converter.
export const isHeic = async () => false
export const heicTo = async () => { throw new Error('HEIC photos are not converted in the sample copy') }
