import type { EmailMessage } from '../email/email-sender.js';

export function confirmationEmail(to: string, link: string, minutes: number): EmailMessage {
  return {
    to,
    subject: 'DigiPrescriber: ইমেইল নিশ্চিত করুন / Confirm your email',
    text: `DigiPrescriber-এ অ্যাকাউন্ট খোলা শেষ করতে নিচের লিংকটি খুলে পাসওয়ার্ড ঠিক করুন।
Open this link to choose a password and finish creating your DigiPrescriber account.

${link}

লিংকটি ${minutes.toLocaleString('bn-BD')} মিনিট কাজ করবে এবং একবারই ব্যবহার করা যাবে।
The link works once, for ${minutes} minutes.

আপনি অনুরোধ না করে থাকলে এই ইমেইল উপেক্ষা করুন।
If you did not ask for this, ignore this email.
`,
  };
}

export function existingAccountEmail(to: string, link: string): EmailMessage {
  return {
    to,
    subject: 'DigiPrescriber: আপনার অ্যাকাউন্ট আগে থেকেই আছে / You already have an account',
    text: `এই ইমেইল দিয়ে নতুন অ্যাকাউন্ট খোলার চেষ্টা হয়েছে, কিন্তু আপনার অ্যাকাউন্ট আগে থেকেই আছে। সাইন-ইন করুন:
Someone tried to register with this email, but you already have an account. Sign in here:

${link}

আপনি অনুরোধ না করে থাকলে কিছু করতে হবে না।
If this was not you, no action is needed.
`,
  };
}

export function passwordResetEmail(to: string, link: string, minutes: number): EmailMessage {
  return {
    to,
    subject: 'DigiPrescriber: নতুন পাসওয়ার্ড ঠিক করুন / Reset your password',
    text: `নতুন পাসওয়ার্ড ঠিক করতে নিচের লিংকটি খুলুন।
Open this link to choose a new password.

${link}

লিংকটি ${minutes.toLocaleString('bn-BD')} মিনিট কাজ করবে এবং একবারই ব্যবহার করা যাবে।
The link works once, for ${minutes} minutes.

আপনি অনুরোধ না করে থাকলে এই ইমেইল উপেক্ষা করুন। আপনার পাসওয়ার্ড বদলায়নি।
If you did not ask for this, ignore this email. Your password has not changed.
`,
  };
}

export function noAccountEmail(to: string, link: string): EmailMessage {
  return {
    to,
    subject: 'DigiPrescriber: এই ইমেইলে সক্রিয় অ্যাকাউন্ট নেই / No active account',
    text: `এই ইমেইলের পাসওয়ার্ড বদলানোর অনুরোধ এসেছে, কিন্তু এই ঠিকানায় কোনো সক্রিয় অ্যাকাউন্ট নেই। অন্য ইমেইল ব্যবহার করেছিলেন কি না দেখুন, অথবা অ্যাকাউন্ট খুলুন:
Someone asked to reset the password for this email, but it has no active account. Check whether you used another address, or register here:

${link}

আপনি অনুরোধ না করে থাকলে কিছু করতে হবে না।
If this was not you, no action is needed.
`,
  };
}

export function passwordChangedEmail(to: string, link: string): EmailMessage {
  return {
    to,
    subject: 'DigiPrescriber: আপনার পাসওয়ার্ড বদলানো হয়েছে / Your password was changed',
    text: `আপনার পাসওয়ার্ড বদলানো হয়েছে এবং সব ডিভাইস থেকে সাইন-আউট করা হয়েছে।
Your password was changed and all devices were signed out.

আপনি এটি না করে থাকলে এখনই আবার পাসওয়ার্ড বদলান:
If this was not you, reset your password now:

${link}
`,
  };
}
