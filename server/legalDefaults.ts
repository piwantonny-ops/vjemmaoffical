import type { BusinessService, LegalPolicy } from '../src/types';

const EFFECTIVE_DATE = '2026-12-29';
const NOW_ISO = new Date().toISOString();

export const DEFAULT_LEGAL_POLICIES: LegalPolicy[] = [
  {
    id: 'pol_privacy',
    slug: 'privacy-policy',
    title: 'Privacy Policy',
    category: 'privacy',
    summary: 'How VJ Emma True Light Production collects, uses, protects, retains, and shares personal information under Uganda data protection standards.',
    effectiveDate: EFFECTIVE_DATE,
    version: 2,
    isPublished: true,
    sortOrder: 1,
    updatedAt: NOW_ISO,
    updatedBy: 'system',
    history: [],
    content: `## 1. Who We Are
VJ Emma True Light Production – The Pride of Luo operates https://vjemma.site from Uganda. We are committed to handling customer information responsibly and transparently in line with Uganda's Data Protection and Privacy Act, 2019 and its applicable regulations.

For privacy questions, please contact us using the official support email and phone details configured on this website (shown in the footer and at the bottom of this page).

## 2. Information We Collect
We collect only the information needed to provide our streaming, download, advertising, and studio services:
- Identity and contact details: your full name, phone number (used for account identification and mobile money payments), and email address.
- Account and login information: securely salted and hashed passwords, account status, active session device labels, IP addresses, and the date and policy version accepted during registration.
- Subscription and payment records: selected subscription plan, UGX amount, payment gateway chosen (such as IntesaPay or GoSentePay), transaction reference, verification status, and start/expiry dates. We never collect or store your Mobile Money PIN or full card number.
- Viewing history and preferences: movies or episodes you watch, resume positions ("Continue Watching"), likes, watchlist items, comments, and subtitle or playback preferences.
- Movie requests and enquiries: titles you request, support enquiries, refund requests, studio service bookings, and paid banner advertising enquiries.
- Cookies and technical information: essential browser storage and technical request logs needed for site security, session handling, and playback performance.

## 3. Why We Collect and How We Use Your Information
- To create, authenticate, and protect your account and active sessions.
- To verify payments server-side and activate or extend subscriptions accurately in Africa/Kampala (EAT) time.
- To remember where you stopped watching, save your watchlist, and deliver requested playback quality.
- To respond to movie requests, support tickets, refund reviews, studio service bookings, and advertising enquiries.
- To prevent fraud, unauthorized access, payment abuse, and platform attacks.
- To comply with applicable Ugandan legal, accounting, and tax obligations.

We only send optional promotional or marketing updates if you explicitly opt in. You may withdraw that consent at any time.

## 4. Service Providers That May Process Information
We do not sell your personal information. However, essential third-party service providers process limited information strictly as needed to operate vjemma.site:
- Payment providers (such as IntesaPay Uganda and GoSentePay, and any additional enabled gateways) process transaction references, amounts, and payer phone numbers or emails to complete and verify payments.
- Cloud hosting, database, and media storage providers (including Cloudflare services such as R2, Workers, and D1 where enabled) deliver the website, API endpoints, and authorized media streams.
- Email or messaging services, when configured, deliver account notifications and support replies.

## 5. How We Protect Information
- Passwords are stored using salted cryptographic hashing, never plain text.
- Payment gateway keys and storage credentials are encrypted on the server and never sent to customer browsers.
- Access controls, rate limiting, and optional administrator Two-Factor Authentication (2FA) protect sensitive operations.

## 6. How Long We Keep Information
We retain account details while your account remains active. Payment and accounting records are retained only as long as necessary to provide support, resolve payment disputes, and meet Ugandan legal and financial record-keeping obligations. Server security logs and inactive session tokens are cleared periodically.

## 7. Requests for Correction or Deletion
You may update your name or phone number inside My Account at any time. To request a copy, correction, or deletion of your personal information—or to close your account—contact us through the official email or phone number shown on this page. Note that minimal transaction records required by law or dispute resolution may be retained securely even after account closure.

## 8. Contacting Us About Privacy
If you have any privacy concern or complaint, please reach out through our official contact details below. We will review and respond fairly and promptly. If your concern remains unresolved, you also have the right to contact Uganda's Personal Data Protection Office (PDPO).`,
  },
  {
    id: 'pol_terms',
    slug: 'terms-and-conditions',
    title: 'Terms and Conditions',
    category: 'commercial',
    summary: 'The clear rules governing registration, accounts, subscriptions, streaming, downloads, user content, advertising, and use of vjemma.site.',
    effectiveDate: EFFECTIVE_DATE,
    version: 2,
    isPublished: true,
    sortOrder: 2,
    updatedAt: NOW_ISO,
    updatedBy: 'system',
    history: [],
    content: `## 1. Acceptance and Who May Register
By accessing or using https://vjemma.site, you agree to these Terms and Conditions and our linked policies. To register an account, you must provide accurate information and be legally able to enter into an agreement under the laws of Uganda, or use the platform with permission from a parent or legal guardian.

## 2. Account Registration and Security
- You must register with your real name, active email address, and valid phone number.
- Keep your password confidential and do not share it with others.
- You are responsible for activity conducted under your account unless you promptly notify us of unauthorized access.
- Use the active sessions panel in My Account to sign out from devices you no longer use or recognize.

## 3. Customer Responsibilities
You agree to use vjemma.site lawfully, respectfully, and only for personal, non-commercial viewing (or authorized business enquiries and approved advertising). You must not interfere with the platform's security, servers, or other customers' enjoyment.

## 4. Subscription Access and Payment Requirements
- Paid plans unlock streaming access—and download permissions where included—for the selected duration only.
- Available plans and prices in Ugandan Shillings (UGX) are displayed clearly before payment (see our Subscription and Payment Policy).
- Payments must be made through our supported, server-verified gateways. No subscription becomes active until payment is verified on the server.

## 5. Subscription Activation and Expiry
- Active plans start once verified and expire automatically at the end of the purchased duration, displayed in East Africa Time (EAT, UTC+3).
- When a plan expires, paid streaming and download access pauses until you renew.
- Plans do not automatically renew or charge your account without your explicit action and clear agreement.

## 6. Streaming, Downloads, and Prohibited Copying
- Streams and downloads are strictly for personal, private viewing.
- Copying, screen-recording, rebroadcasting, reselling, uploading to Telegram/WhatsApp groups/YouTube/other websites, or bypassing access controls is strictly prohibited.

## 7. Comments and User-Generated Content
When posting comments, remain respectful and truthful. Do not post spam, hate speech, harassment, misleading claims, illegal links, or other people's private information. We may hide or remove content that violates these Terms or our Acceptable Use Policy.

## 8. Movie Requests
Customers may request titles through the Movie Requests feature. Submitting a request helps us prioritize future licensing and translations, but does not guarantee availability or a specific release date.

## 9. Advertisements and Studio Services
The homepage banner may display movie promotions, studio announcements, and approved paid customer advertisements. External links lead to third-party businesses or platforms we do not control. Studio and business services (Audio Production, Video Production, Computer Training, and Secretarial Services) are arranged separately through our official contact channels.

## 10. Account Suspension
We may temporarily suspend or permanently close accounts involved in fraud, payment disputes caused by abuse, unauthorized copying/redistribution, hacking attempts, harassment, or repeated policy violations. Where appropriate, we will notify the customer and allow them to raise an explanation.

## 11. Website Maintenance and Service Availability
We strive to keep vjemma.site fast and available, but scheduled maintenance, upgrades, internet disruptions, or third-party cloud/payment outages may temporarily affect access.

## 12. Changes to These Terms
We may update these Terms as our platform or legal obligations evolve. Updated versions are posted on this page with their version number and effective date. Continued use of the website after updates means you accept the revised Terms.

## 13. Complaint Procedures
If you have a complaint about your account, a payment, content, or service, contact us using the official support email or phone number displayed on this page. Provide relevant details (such as your registered phone number or transaction reference) so we can investigate fairly and respond.`,
  },
  {
    id: 'pol_cookies',
    slug: 'cookie-policy',
    title: 'Cookie Policy',
    category: 'privacy',
    summary: 'Clear explanation of essential cookies, session storage, preference storage, and how you control non-essential cookies.',
    effectiveDate: EFFECTIVE_DATE,
    version: 2,
    isPublished: true,
    sortOrder: 3,
    updatedAt: NOW_ISO,
    updatedBy: 'system',
    history: [],
    content: `## 1. What Are Cookies and Browser Storage?
Cookies and browser storage (such as localStorage) are small pieces of data saved by your browser to help a website work smoothly, remember your choices, and keep your session safe.

## 2. Essential Cookies and Storage (Always On)
These are strictly required for core website functionality and cannot be turned off without breaking basic features:
- Security and form protection: help prevent unauthorized requests and protect sign-in and payment flows.
- Cookie preference record: remembers the cookie consent choice you selected so we do not repeatedly prompt you.

## 3. Login and Session Data
When you sign in, your active session token is kept securely for authentication while using your account. Signing out or closing your browser session removes access on that device.

## 4. Preference Storage (Optional / Non-Essential)
With your permission, the site may save convenience preferences such as your chosen playback volume, preferred streaming quality, subtitle settings, and interface display choices. You can choose whether to allow optional preference storage using the Cookie Settings control shown on the website.

## 5. Analytics Cookies
At this time, VJ Emma True Light Production does NOT run third-party advertising analytics pixels or cross-site tracking cookies inside the core application. If we ever add privacy-respecting analytics in the future, we will update this policy first and ask for your consent before activating non-essential tracking.

## 6. Advertising or Tracking Cookies
We do NOT install third-party behavioral advertising trackers or cross-website retargeting cookies on vjemma.site. Promotional banners hosted on our homepage are served directly by our platform without building third-party tracking profiles about you.

## 7. Third-Party Video Embeds and Links
If you choose to watch an embedded external video (such as YouTube, Vimeo, Facebook, or TikTok) or click an external banner destination, that external platform may set its own cookies under its own privacy and cookie policies.

## 8. Managing Your Cookie Choices
- Use the "Cookie Preferences" button in the website footer at any time to allow or reject non-essential cookies.
- You may also clear or block cookies through your browser settings on Android, iPhone, tablet, or desktop.`,
  },
  {
    id: 'pol_subscription',
    slug: 'subscription-payment-policy',
    title: 'Subscription and Payment Policy',
    category: 'commercial',
    summary: 'Official UGX subscription plans (1 day, 3 days, 1 week, 1 month), supported payment methods, server verification, and payment issue help.',
    effectiveDate: EFFECTIVE_DATE,
    version: 2,
    isPublished: true,
    sortOrder: 4,
    updatedAt: NOW_ISO,
    updatedBy: 'system',
    history: [],
    content: `## 1. Available Subscription Plans (UGX)
We offer four clear, prepaid subscription plans priced in Ugandan Shillings (UGX):
- 1 Day Pass: UGX 2,000 (24 hours access)
- 3 Days Pass: UGX 3,000 (72 hours access)
- 1 Week Pass: UGX 7,000 (7 days access)
- 1 Month Pass: UGX 15,000 (30 days access)

Any changes to plan prices apply only to future purchases and will always be shown clearly before you pay.

## 2. How Customers Pay
1. Sign in or create an account on https://vjemma.site.
2. Open the Subscription Plans section and choose your preferred plan.
3. Select an enabled payment gateway (such as IntesaPay Uganda or GoSentePay).
4. Enter your Mobile Money number (MTN MoMo or Airtel Money) and approve the payment prompt on your phone using your PIN.

Never share your Mobile Money PIN with anyone, including support staff.

## 3. Supported Payment Methods
Depending on which gateways are enabled by the administrator, we support MTN MoMo, Airtel Money, and supported bank cards processed through IntesaPay Uganda and GoSentePay. Standard mobile money operator charges applied by MTN or Airtel are set by those networks.

## 4. Server-Side Payment Verification
A subscription is activated ONLY after our server receives and verifies a confirmed successful payment and matching UGX amount directly from the payment provider. Clicking a button, closing a prompt, or sending an unverified screenshot does NOT activate access.

## 5. Subscription Activation and Expiry
- Access activates immediately once server verification completes.
- Start and expiry times are displayed in Africa/Kampala (East Africa Time, EAT, UTC+3).
- Access ends automatically when your purchased duration expires.

## 6. Renewal (No Automatic Renewal)
Subscriptions are strictly prepaid and do NOT automatically renew or automatically charge your phone or card. If you want to continue watching after expiry—or extend an active plan—you manually choose and pay for a new plan. Renewing while active adds the new days onto your existing expiry date.

## 7. Failed Transactions
If you cancel a Mobile Money prompt, enter the wrong PIN, have insufficient balance, or the gateway declines the request, the payment is marked as failed and no subscription is activated.

## 8. Pending Payments
Sometimes Mobile Money networks delay confirmations. If money was deducted from your phone while your payment still shows "Pending", please wait a few minutes and refresh My Account before attempting to pay again.

## 9. Duplicate Payments
Do not submit repeated payments while a transaction is still pending. If a network retry causes you to be charged twice for the same period, keep both transaction references and report them to support for prompt verification and fair resolution (see our Refund and Cancellation Policy).

## 10. How to Report Payment Problems
Contact us via the official support email or WhatsApp/phone number listed below with:
- Your registered full name and phone number.
- Your payment reference (e.g., VJE-...).
- The date, time, gateway used, and amount paid in UGX.`,
  },
  {
    id: 'pol_refund',
    slug: 'refund-cancellation-policy',
    title: 'Refund and Cancellation Policy',
    category: 'commercial',
    summary: 'Fair and transparent process for refund requests, duplicate or failed payments, unactivated subscriptions, outages, and cancellations.',
    effectiveDate: EFFECTIVE_DATE,
    version: 2,
    isPublished: true,
    sortOrder: 5,
    updatedAt: NOW_ISO,
    updatedBy: 'system',
    history: [],
    content: `## 1. Our Fair Refund Commitment
VJ Emma True Light Production respects Ugandan consumer protection and electronic-transaction principles. We do not apply a blanket "no refunds under any circumstance" rule. Every genuine payment or service issue is reviewed fairly based on verified transaction records and applicable law.

## 2. Duplicate Payments
If our records and the payment gateway confirm you were charged more than once for the same subscription period or advertising booking, we will offer either a refund of the duplicate charge or—if you prefer—equivalent subscription time or advertising credit.

## 3. Failed Payments Where Money Was Deducted
If a transaction fails on the platform after funds were debited from your Mobile Money or card account, we will coordinate with the payment provider (IntesaPay or GoSentePay) to trace the transaction. Once confirmed, we will either activate your intended plan or assist with reversal/refund of the uncredited amount.

## 4. Payment Made But Subscription Not Activated
If your verified payment succeeded and your subscription did not activate automatically, report your transaction reference to our support team. We prioritize checking the provider status, activating your full purchased duration from the time of activation, or issuing a refund if we cannot provide the paid service.

## 5. Technical Service Interruptions
If a major technical interruption on our side prevents you from accessing an active paid subscription for an extended period, please report it to support. Depending on the verified impact, we may extend your subscription to compensate for lost time or offer a fair refund or credit.

## 6. How Cancellation Works
- Streaming subscriptions are prepaid and do not auto-renew. You can stop renewing anytime with no cancellation fee, and your remaining active days continue until expiry.
- If you purchased a plan by mistake and have not yet accessed paid streams or downloads, contact support right away so we can review your cancellation request fairly.
- For paid banner advertising bookings and studio services, cancellation handling depends on whether the advert has gone live or studio work has already started.

## 7. How Refund Requests Are Reviewed
1. Submit your request through our official support email or WhatsApp/phone number with your name, registered phone number, transaction reference, and reason.
2. We verify the transaction directly with the payment gateway and check platform access logs.
3. We keep your request logged fairly without inventing arbitrary exclusions that remove your lawful consumer rights.

## 8. How Customers Are Informed of Decisions
Once our review is complete, we will contact you directly using your registered email address or phone/WhatsApp number explaining the outcome clearly, any approved refund or extension details, and how to follow up if you disagree with the decision.`,
  },
  {
    id: 'pol_copyright',
    slug: 'copyright-ip-policy',
    title: 'Copyright and Intellectual Property Policy',
    category: 'content',
    summary: 'Ownership rules for VJ Emma branding, translations, third-party movies/music, and fair copyright complaint review procedures.',
    effectiveDate: EFFECTIVE_DATE,
    version: 2,
    isPublished: true,
    sortOrder: 6,
    updatedAt: NOW_ISO,
    updatedBy: 'system',
    history: [],
    content: `## 1. Website Branding and Original Production Work
The name "VJ Emma True Light Production – The Pride of Luo", the official VJ Emma logo, website layout, software, original studio productions, promotional graphics, and original Luo translation narration created by VJ Emma True Light Production belong to us or our licensors and are protected by copyright and applicable intellectual property laws.

## 2. Posters, Images, and Third-Party Content
We do NOT claim automatic ownership over every movie, television series, poster, song, or promotional image displayed on the platform.
- Third-party movies, series, soundtracks, artwork, and trademarks belong to their respective copyright holders, filmmakers, studios, and licensors.
- Movies, translations, and other content are intended to be distributed on vjemma.site only where the necessary rights, permissions, or licences have been obtained.
- Paid customer advertising materials remain the property of the respective advertiser, who confirms they hold the rights to use the images, logos, and text they supply.

## 3. Restrictions on Copying and Commercial Reuse
You may not copy, download without authorization, resell, publicly screen, rebroadcast, distort our official logo, or commercially reuse any protected material from this website without written permission from the rightful owner.

## 4. Submitting a Copyright Complaint
If you are a copyright owner—or authorized to act on behalf of one—and believe material on https://vjemma.site infringes your rights, please contact our official support email with:
- Your full name, organization (if applicable), email address, and phone number.
- Identification of the copyrighted work you claim has been infringed.
- The exact URL or movie/banner title on vjemma.site where the material appears.
- Evidence or documentation showing ownership or authorization to act for the rights holder.
- A good-faith statement that the complaint is accurate and authorized.

## 5. How Complaints Are Reviewed and Disputed Material Restricted
- We acknowledge and review copyright complaints promptly and fairly.
- While a credible complaint is under investigation, we may temporarily restrict or unpublish the disputed catalog entry or banner without deleting unrelated media files from storage.
- The uploader or relevant party may submit supporting licensing details for counter-review where appropriate.

## 6. Repeat Infringements
Accounts or advertisers found submitting infringing content repeatedly may be suspended or permanently removed from the platform.`,
  },
  {
    id: 'pol_streaming_rules',
    slug: 'streaming-downloading-rules',
    title: 'Movie Streaming and Downloading Rules',
    category: 'content',
    summary: 'Personal viewing rules, subscription requirements, download permissions, anti-piracy standards, and playback reporting.',
    effectiveDate: EFFECTIVE_DATE,
    version: 2,
    isPublished: true,
    sortOrder: 7,
    updatedAt: NOW_ISO,
    updatedBy: 'system',
    history: [],
    content: `## 1. Subscription Access
Streaming and downloading protected titles requires an active, server-verified subscription plan. Legal policy pages, studio services information, homepage promotional banners, and general catalog browsing remain accessible without a subscription.

## 2. Personal Viewing Only
Access is granted solely for your personal, private viewing on supported devices (Android, iPhone, tablet, or desktop). Public screening, cinema resale, TV broadcast, or charging others to watch your stream is prohibited.

## 3. Streaming Restrictions
- Use only the official vjemma.site video player.
- Stream URLs and access tokens are time-limited and may not be shared or embedded on external websites.
- Streaming quality depends on your plan allowance, device capability, browser codec support, and internet speed.

## 4. Download Permissions
- Downloading is available only on subscription plans that explicitly include downloads.
- Download authorization links are short-lived and generated strictly for active subscribers.
- Downloaded files are intended only for personal offline playback—not redistribution.

## 5. Prohibited Redistribution and Unauthorized Recording
You must NOT:
- Upload downloaded or recorded movies to Telegram, WhatsApp groups, YouTube, TikTok, Facebook, file-sharing sites, or rival platforms.
- Screen-record, rip, or capture protected streams for distribution.
- Sell or distribute copies on flash drives, discs, or phones.

## 6. Account Sharing Rules
Your account is meant for personal use. To protect security and platform fairness, excessive simultaneous logins or sharing login credentials widely outside your household may trigger session limits or account review.

## 7. Bypassing Access Controls
Attempting to bypass subscription checks, manipulate API requests, scrape protected media URLs, or extract files from Cloudflare R2 storage without authorization is strictly forbidden.

## 8. Reporting Unavailable Movies or Playback Problems
If a movie fails to load, has missing audio, buffers repeatedly, or shows an outdated link, please report the movie title, device type, and browser using our official WhatsApp/phone or email support channels so we can fix it quickly.`,
  },
  {
    id: 'pol_acceptable_use',
    slug: 'acceptable-use-policy',
    title: 'Acceptable Use Policy',
    category: 'content',
    summary: 'Safety and conduct rules prohibiting fraud, hacking, malware, spam, harassment, impersonation, and security bypass attempts.',
    effectiveDate: EFFECTIVE_DATE,
    version: 2,
    isPublished: true,
    sortOrder: 8,
    updatedAt: NOW_ISO,
    updatedBy: 'system',
    history: [],
    content: `## 1. Prohibited Activities
To keep VJ Emma True Light Production safe for everyone, you must NOT engage in any of the following:
- Fraudulent payments: initiating fake payments, abusing chargebacks, or sending manipulated payment confirmations/webhooks.
- Unauthorized account access: attempting to sign in to another customer's account or the administrator dashboard (/admin).
- Hacking and attacks: vulnerability probing without permission, denial-of-service attacks, automated scraping, or API abuse.
- Malware uploads: uploading viruses, trojans, malicious scripts, or disguised harmful files through any form (including advertising enquiries or movie requests).
- Spam: sending repetitive unsolicited messages, fake movie requests, or promotional links in comment sections.
- Abusive comments and harassment: posting hate speech, threats, defamation, explicit sexual abuse, or bullying remarks.
- Impersonation: pretending to be VJ Emma staff, another customer, a payment provider, or another business.
- Unauthorized redistribution: copying, leaking, or selling protected movies, audio, or website code.
- Bypassing subscriptions or security controls: circumventing paywalls, expired tokens, download limits, or rate limits.

## 2. How Violations Are Investigated Fairly
When a violation is reported or detected:
1. We review the relevant logs, comment history, or payment records objectively.
2. Depending on severity, we may remove offending comments, pause downloads, temporarily suspend the account, or permanently terminate access.
3. For non-severe first-time misunderstandings, we aim to warn or request clarification before taking permanent action.
4. Serious fraud, cybercrime, or lawful requests may be escalated to relevant authorities.

## 3. Appealing a Decision
If you believe your comment was removed or your account was restricted in error, contact our official support team with your registered details so we can review your case fairly.`,
  },
  {
    id: 'pol_disclaimer',
    slug: 'disclaimer',
    title: 'Website Disclaimer',
    category: 'content',
    summary: 'Honest notices about website purpose, availability, maintenance, external links, third-party dependencies, and lawful liability limits.',
    effectiveDate: EFFECTIVE_DATE,
    version: 2,
    isPublished: true,
    sortOrder: 9,
    updatedAt: NOW_ISO,
    updatedBy: 'system',
    history: [],
    content: `## 1. Purpose of This Website
https://vjemma.site provides a movie-streaming and downloading platform, studio and business service information (Audio Production, Video Production, Computer Training, and Secretarial Services), promotional displays, and paid advertising booking enquiries operated by VJ Emma True Light Production – The Pride of Luo.

## 2. Service Availability and Maintenance
While we work hard to keep vjemma.site reliable, we cannot promise completely uninterrupted or error-free operation at all times. Access may temporarily pause for maintenance, software updates, security improvements, or unforeseen technical faults.

## 3. Third-Party Service Dependencies
Key features rely on external providers, including mobile network operators (MTN, Airtel), payment gateways (IntesaPay Uganda, GoSentePay), cloud hosting and storage providers (such as Cloudflare), and customers' own internet connections and devices. We are not responsible for delays or outages caused solely by third-party networks or incompatible user devices.

## 4. External Links and Paid Advertisements
Links to social platforms (YouTube, TikTok, Facebook, Instagram, Telegram, WhatsApp, X) and paid customer advertisements lead to external websites or businesses we do not own or operate. Please review those third parties' own terms and privacy policies before transacting with them.

## 5. Movie Information Accuracy
We strive to keep movie titles, release years, descriptions, durations, and format indicators accurate. Minor catalog metadata inaccuracies may occasionally occur and will be corrected once noticed or reported.

## 6. Appropriate Limitations of Responsibility
To the extent permitted by applicable Ugandan law, VJ Emma True Light Production is not responsible for indirect or incidental losses outside our reasonable control (such as personal mobile data charges or device incompatibility). Nothing in this Disclaimer is intended to exclude or remove any customer right or legal obligation that cannot lawfully be excluded under the laws of the Republic of Uganda.`,
  },
  {
    id: 'pol_contact_support',
    slug: 'contact-support-policy',
    title: 'Contact and Customer Support Policy',
    category: 'support',
    summary: 'How to reach VJ Emma True Light Production for accounts, payments, streaming, downloads, privacy, refunds, services, and adverts.',
    effectiveDate: EFFECTIVE_DATE,
    version: 2,
    isPublished: true,
    sortOrder: 10,
    updatedAt: NOW_ISO,
    updatedBy: 'system',
    history: [],
    content: `## 1. Official Contact Channels
Always reach us using the real contact details currently configured in our website settings (displayed clearly at the bottom of this page and in the website footer). Do not trust unofficial numbers or social media accounts claiming to represent VJ Emma True Light Production.

## 2. Topics Our Support Team Handles
- Registration & login help: account creation, password issues, or locked/suspended account inquiries.
- Payments & subscriptions: pending, failed, or duplicate transactions, plan activation, and expiry checks.
- Streaming & downloads: buffering, browser format compatibility, missing episodes, or broken links.
- Movie requests: suggesting new Luo-translated movies or checking request status.
- Privacy complaints & data rights: access, correction, deletion, or consent withdrawal requests.
- Refunds & cancellations: reviewing verified billing issues fairly.
- Business services: Audio Production, Video Production, Computer Training, and Secretarial Services bookings.
- Advertising enquiries: booking or renewing homepage banner space (UGX 15,000 per week).

## 3. Helpful Details to Include
- Your registered full name and phone number or email.
- For payments/refunds: your transaction reference (e.g., VJE-...), gateway used, date, and amount in UGX.
- For playback problems: movie/episode title, device type, and browser name.
- For advertising enquiries: business name, preferred start date, duration in weeks, and banner artwork.

## 4. Safety Reminder
VJ Emma True Light Production staff will NEVER ask you for your account password, Mobile Money PIN, or authenticator 2FA code.`,
  },
  {
    id: 'pol_data_protection',
    slug: 'data-protection-rights',
    title: 'Data Protection and Customer Rights Policy',
    category: 'privacy',
    summary: 'Your data rights aligned with Uganda’s Data Protection and Privacy Act, 2019 — access, correction, deletion, consent, security, and complaints.',
    effectiveDate: EFFECTIVE_DATE,
    version: 2,
    isPublished: true,
    sortOrder: 11,
    updatedAt: NOW_ISO,
    updatedBy: 'system',
    history: [],
    content: `## 1. Legal Alignment (Uganda Data Protection and Privacy Act, 2019)
VJ Emma True Light Production handles personal data in alignment with Uganda's Data Protection and Privacy Act, 2019 and its applicable regulations. We aim to collect only necessary data, keep it accurate, use it for clear purposes, and protect it with appropriate technical safeguards.

## 2. Your Rights as a Customer
- Right to access: ask what personal information we hold about your account.
- Right to correction: update inaccurate name or phone information in My Account or ask support to correct account details.
- Right to deletion: request deletion or account closure where no legal obligation requires retention (note: essential accounting/payment records may remain securely archived where required by law).
- Right to informed consent: read and accept our Terms and Privacy Policy before registering; optional marketing consent is never pre-ticked.
- Right to withdraw consent: stop optional marketing updates or adjust non-essential cookie preferences at any time.
- Right to complain: contact our support team about any concern, or escalate unresolved data protection complaints to Uganda's Personal Data Protection Office (PDPO).

## 3. Data Security Safeguards
- Password hashing (scrypt with random salts).
- Server-side encryption for gateway secrets and storage keys.
- Active session controls so you can view and revoke logged-in devices.
- Rate limiting on login, registration, and payment endpoints, plus optional administrator Two-Factor Authentication (2FA).

## 4. Retention and Data Sharing
We retain data only as long as reasonably required for account operation, customer support, fraud prevention, and Ugandan tax/accounting obligations. We share limited necessary data only with essential service providers (payment gateways, hosting/storage providers) or where required by law. We never sell personal data.

## 5. How to Exercise Your Rights
Contact us using the official email or WhatsApp/phone number shown on this page from your registered contact details. To prevent unauthorized changes, we verify account ownership before disclosing or deleting personal records.`,
  },
  {
    id: 'pol_advertising',
    slug: 'advertising-promotional-policy',
    title: 'Advertising and Promotional Services Policy',
    category: 'commercial',
    summary: 'How to advertise on the VJ Emma homepage banner at UGX 15,000 per week — rules, approval, content standards, renewals, and enquiries.',
    effectiveDate: EFFECTIVE_DATE,
    version: 2,
    isPublished: true,
    sortOrder: 12,
    updatedAt: NOW_ISO,
    updatedBy: 'system',
    history: [],
    content: `## 1. Available Advertising Space
VJ Emma True Light Production offers prominent homepage banner carousel space suitable for local businesses, events, music releases, churches, schools, studios, and special promotions viewed across mobile, tablet, and desktop.

## 2. Standard Weekly Banner Price
- Weekly homepage banner advertising price: UGX 15,000 per week (7 days).
- Total price is calculated transparently by the number of weeks requested (for example, 2 weeks = UGX 30,000).
- All advertising bookings are subject to slot availability and administrator approval.

## 3. Duration and Scheduling
Advertisers may request a preferred start date and duration in weeks. Once approved and payment is manually confirmed by the administrator, your banner is scheduled with clear start and expiry dates.

## 4. Image and Content Requirements
- Images must be clear, high-resolution, and supplied in standard formats (JPG, PNG, or WebP).
- Our banner player defaults to "Fit Entire Image" so your poster text, faces, and logos are NOT cropped, stretched, or distorted.
- Supplying separate desktop (landscape) and mobile (square/portrait) versions is welcomed for maximum visual impact.
- Destination links must point to a safe, working, legitimate website, WhatsApp chat, or official social media page.

## 5. Approval of Adverts (No Automatic Publishing)
Every advertising enquiry is reviewed manually before going live. Submitting an enquiry does NOT automatically publish an advert, and payments are never marked confirmed until verified by the administrator.

## 6. Prohibited Advertising Content
We reject advertisements containing:
- Illegal products, scams, pyramid schemes, or misleading claims.
- Explicit pornography, hate speech, violence, or defamatory material.
- Malware, phishing links, or deceptive download traps.
- Unauthorized copyrighted logos, images, or celebrity endorsements.

## 7. Advertiser Responsibility
The advertiser is solely responsible for ensuring they hold the legal rights, licences, and permissions for all images, trademarks, claims, and contact information supplied for their advertisement.

## 8. How to Request Advertising Space
Click "Advertise Here (UGX 15,000/wk)" on the homepage (or visit /advertise) to submit your booking enquiry with your name, business name, phone number, email (optional), artwork, destination link, preferred start date, requested duration, and short description.

## 9. Renewals and Enquiries
To renew an active or expired banner advertisement, or ask about custom campaign placements, contact us using the official phone/WhatsApp or email details shown below before your expiry date.`,
  },
];

export const DEFAULT_BUSINESS_SERVICES: BusinessService[] = [
  {
    id: 'srv_audio',
    slug: 'audio-production',
    title: 'Audio Production',
    tagline: 'Studio voice-overs, Luo translations, gospel & music mastering.',
    description:
      'Professional recording, mixing, mastering, jingles, adverts, and crystal-clear Luo movie voice translation produced in our True Light studio.',
    highlights: [
      'Luo movie translation & voice narration',
      'Music recording, mixing & mastering',
      'Radio adverts, church audio & jingles',
      'Audio cleanup & podcast editing',
    ],
    pricingNote: 'Custom quote per project or studio hour',
    turnaround: '24–72 hours for most voice & advert jobs',
    contactCta: 'Book Audio Studio',
    isEnabled: true,
    sortOrder: 1,
  },
  {
    id: 'srv_video',
    slug: 'video-production',
    title: 'Video Production',
    tagline: 'Cinematic filming, editing, color grading & live event coverage.',
    description:
      'End-to-end video capture and post-production for music videos, weddings, documentaries, corporate promos, church broadcasts, and movie trailers.',
    highlights: [
      '4K / Full HD event & wedding filming',
      'Music videos, short films & documentaries',
      'Color grading, motion graphics & subtitles',
      'YouTube & social media promo cuts',
    ],
    pricingNote: 'Flexible packages in UGX',
    turnaround: '3–10 days depending on shoot length',
    contactCta: 'Request Video Quote',
    isEnabled: true,
    sortOrder: 2,
  },
  {
    id: 'srv_training',
    slug: 'computer-training',
    title: 'Computer Training',
    tagline: 'Hands-on ICT skills for students, offices, and creatives.',
    description:
      'Practical beginner-to-intermediate training covering Microsoft Office, internet safety, graphics design, video editing basics, and modern digital productivity.',
    highlights: [
      'MS Word, Excel, PowerPoint & typing mastery',
      'Email, online research & digital safety',
      'Starter graphics & video editing workshops',
      'One-on-one or small group schedules',
    ],
    pricingNote: 'Affordable weekly & monthly cohorts',
    turnaround: 'Flexible weekday & weekend classes',
    contactCta: 'Enroll in Training',
    isEnabled: true,
    sortOrder: 3,
  },
  {
    id: 'srv_secretarial',
    slug: 'secretarial-services',
    title: 'Secretarial Services',
    tagline: 'Fast typing, printing, formatting, binding & office support.',
    description:
      'Reliable document preparation for businesses, schools, churches, and individuals—delivering neat, accurate, ready-to-submit paperwork on time.',
    highlights: [
      'Typing, proofreading & professional formatting',
      'CVs, business letters, proposals & reports',
      'Printing, photocopying, scanning & binding',
      'PDF conversion & online application assistance',
    ],
    pricingNote: 'Per-page & bulk office rates in UGX',
    turnaround: 'Same-day express service available',
    contactCta: 'Send Document Request',
    isEnabled: true,
    sortOrder: 4,
  },
];
