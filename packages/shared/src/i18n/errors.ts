import type { Language } from '../schemas/auth.js';

/** Public error codes. Messages are generic on purpose (standing rule S9, no account enumeration A4). */
export const ERROR_CODES = [
  'VALIDATION_FAILED',
  'INVALID_INPUT',
  'INVALID_CREDENTIALS',
  'MOBILE_NOT_VERIFIED',
  'OTP_INVALID',
  'PASSWORD_POLICY',
  'INVALID_CURRENT_PASSWORD',
  'PASSWORD_CHANGE_REQUIRED',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CSRF_INVALID',
  'ORIGIN_REJECTED',
  'RATE_LIMITED',
  'PAYLOAD_TOO_LARGE',
  'OTP_DELIVERY_UNAVAILABLE',
  'INTERNAL_ERROR',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export const ERROR_MESSAGES: Record<Language, Record<ErrorCode, string>> = {
  en: {
    VALIDATION_FAILED: 'Some fields are missing or invalid. Please check and try again.',
    INVALID_INPUT: 'The request contains invalid data.',
    INVALID_CREDENTIALS:
      'Login failed. After several attempts, wait 15 minutes or reset your password.',
    MOBILE_NOT_VERIFIED: 'Please verify your mobile number with the OTP before logging in.',
    OTP_INVALID: 'The OTP is invalid or has expired. Please request a new one.',
    PASSWORD_POLICY:
      'Choose a longer, less common password that does not contain your name or mobile number.',
    INVALID_CURRENT_PASSWORD: 'Your current password is incorrect.',
    PASSWORD_CHANGE_REQUIRED: 'You must change your password before continuing.',
    UNAUTHENTICATED: 'Please log in to continue.',
    FORBIDDEN: 'You do not have permission to do this.',
    NOT_FOUND: 'The requested resource was not found.',
    CSRF_INVALID: 'Your session token is invalid. Please refresh the page and try again.',
    ORIGIN_REJECTED: 'This request was blocked for security reasons.',
    RATE_LIMITED: 'Too many requests. Please wait and try again later.',
    PAYLOAD_TOO_LARGE: 'The request is too large.',
    OTP_DELIVERY_UNAVAILABLE: 'OTP delivery is temporarily unavailable. Please try again later.',
    INTERNAL_ERROR: 'Something went wrong. Please try again later.',
  },
  hi: {
    VALIDATION_FAILED: 'कुछ फ़ील्ड अधूरी या अमान्य हैं। कृपया जाँच कर फिर से प्रयास करें।',
    INVALID_INPUT: 'अनुरोध में अमान्य डेटा है।',
    INVALID_CREDENTIALS:
      'लॉगिन विफल रहा। कई प्रयासों के बाद 15 मिनट प्रतीक्षा करें या अपना पासवर्ड रीसेट करें।',
    MOBILE_NOT_VERIFIED: 'लॉगिन करने से पहले कृपया OTP से अपना मोबाइल नंबर सत्यापित करें।',
    OTP_INVALID: 'OTP अमान्य है या उसकी समय-सीमा समाप्त हो गई है। कृपया नया OTP मँगाएँ।',
    PASSWORD_POLICY:
      'ऐसा लंबा और कम प्रचलित पासवर्ड चुनें जिसमें आपका नाम या मोबाइल नंबर न हो।',
    INVALID_CURRENT_PASSWORD: 'आपका वर्तमान पासवर्ड गलत है।',
    PASSWORD_CHANGE_REQUIRED: 'आगे बढ़ने से पहले आपको अपना पासवर्ड बदलना होगा।',
    UNAUTHENTICATED: 'जारी रखने के लिए कृपया लॉगिन करें।',
    FORBIDDEN: 'आपको यह करने की अनुमति नहीं है।',
    NOT_FOUND: 'अनुरोधित संसाधन नहीं मिला।',
    CSRF_INVALID: 'आपका सत्र टोकन अमान्य है। कृपया पेज रीफ़्रेश करके फिर से प्रयास करें।',
    ORIGIN_REJECTED: 'सुरक्षा कारणों से यह अनुरोध रोक दिया गया।',
    RATE_LIMITED: 'बहुत अधिक अनुरोध। कृपया कुछ देर बाद फिर से प्रयास करें।',
    PAYLOAD_TOO_LARGE: 'अनुरोध बहुत बड़ा है।',
    OTP_DELIVERY_UNAVAILABLE: 'OTP भेजने की सेवा अभी उपलब्ध नहीं है। कृपया बाद में प्रयास करें।',
    INTERNAL_ERROR: 'कुछ गलत हो गया। कृपया बाद में फिर से प्रयास करें।',
  },
};
