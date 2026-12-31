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
