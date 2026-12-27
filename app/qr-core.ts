// The package root also exports camera controls, writers and unrelated barcode types.
// Bundle only the QR image reader in the worker. No camera API is used by this module.
export {default as BinaryBitmap} from "@zxing/library/es2015/core/BinaryBitmap";
export {default as DecodeHintType} from "@zxing/library/es2015/core/DecodeHintType";
export {default as HybridBinarizer} from "@zxing/library/es2015/core/common/HybridBinarizer";
export {default as QRCodeReader} from "@zxing/library/es2015/core/qrcode/QRCodeReader";
export {default as RGBLuminanceSource} from "@zxing/library/es2015/core/RGBLuminanceSource";
