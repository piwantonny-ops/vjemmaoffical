import { useEffect } from 'react';
import { ArrowLeft, FileText, Megaphone, Printer, ShieldCheck } from 'lucide-react';
import type { LegalPolicy } from '../types';
import { formatKampalaDateTime } from '../utils/kampala';

interface LegalPolicyViewProps {
  policies: LegalPolicy[];
  activeSlug: string;
  supportEmail: string;
  supportPhone: string;
  secondarySupportPhone?: string;
  onSelectPolicy: (slug: string) => void;
  onBack: () => void;
  onOpenAdvertise?: () => void;
}

const CATEGORY_LABELS: Record<LegalPolicy['category'], string> = {
  privacy: 'Privacy & Data Rights',
  commercial: 'Subscriptions & Payments',
  content: 'Content, Copyright & Usage',
  support: 'Contact & Support',
};

function renderStructuredPolicy(content: string) {
  const lines = content.split(/\r?\n/);
  const blocks: { type: 'heading' | 'list' | 'paragraph'; items: string[] }[] = [];

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('## ')) {
      blocks.push({ type: 'heading', items: [line.slice(3).trim()] });
    } else if (line.startsWith('- ') || line.startsWith('* ')) {
      const last = blocks[blocks.length - 1];
      if (last && last.type === 'list') {
        last.items.push(line.slice(2).trim());
      } else {
        blocks.push({ type: 'list', items: [line.slice(2).trim()] });
      }
    } else {
      const last = blocks[blocks.length - 1];
      if (last && last.type === 'paragraph') {
        last.items.push(line);
      } else {
        blocks.push({ type: 'paragraph', items: [line] });
      }
    }
  }

  return blocks.map((block, idx) => {
    if (block.type === 'heading') {
      return (
        <h2 key={idx} className="mt-7 font-display text-lg font-bold text-white print:text-black first:mt-0">
          {block.items[0]}
        </h2>
      );
    }
    if (block.type === 'list') {
      return (
        <ul key={idx} className="mt-2.5 list-disc space-y-2 pl-5 text-sm leading-relaxed text-[#DDD6FE] print:text-neutral-800">
          {block.items.map((item, li) => (
            <li key={li}>{item}</li>
          ))}
        </ul>
      );
    }
    return (
      <p key={idx} className="mt-3 text-sm leading-relaxed text-[#DDD6FE] print:text-neutral-800">
        {block.items.join(' ')}
      </p>
    );
  });
}

export function LegalPolicyView({
  policies,
  activeSlug,
  supportEmail,
  supportPhone,
  secondarySupportPhone,
  onSelectPolicy,
  onBack,
  onOpenAdvertise,
}: LegalPolicyViewProps) {
  const active = policies.find((p) => p.slug === activeSlug) || policies[0];

  useEffect(() => {
    if (!active) return;
    document.title = `${active.title} | VJ Emma True Light Production`;
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc && active.summary) {
      metaDesc.setAttribute('content', active.summary);
    }
  }, [active]);

  if (!active) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-16 text-center">
        <p className="text-sm text-[#CBD5E1]">No published legal policies are available yet.</p>
        <button onClick={onBack} className="mt-4 rounded-lg bg-[#7C3AED] px-4 py-2 text-xs font-semibold text-white">
          Return Home
        </button>
      </div>
    );
  }

  const grouped: Record<LegalPolicy['category'], LegalPolicy[]> = {
    privacy: [],
    commercial: [],
    content: [],
    support: [],
  };
  for (const p of policies) {
    if (grouped[p.category]) {
      grouped[p.category].push(p);
    }
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 print:max-w-none print:px-0 print:py-2">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#C4B5FD] hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to VJ Emma Home
        </button>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#A78BFA]/25 bg-[#160B2C] px-3 py-1.5 text-xs text-[#DDD6FE] hover:bg-[#281450]"
        >
          <Printer className="h-3.5 w-3.5 text-[#E5C158]" />
          Print Policy
        </button>
      </div>

      {/* Mobile policy switcher */}
      <div className="mb-5 lg:hidden print:hidden">
        <label htmlFor="mobile-policy-select" className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[#E5C158]">
          <ShieldCheck className="h-4 w-4" />
          Switch Legal Policy ({policies.length} available)
        </label>
        <select
          id="mobile-policy-select"
          value={active.slug}
          onChange={(e) => onSelectPolicy(e.target.value)}
          className="w-full rounded-xl border border-[#A78BFA]/30 bg-[#160B2C] px-3 py-2.5 text-sm text-white focus:border-[#7C3AED] focus:outline-none"
        >
          {(['privacy', 'commercial', 'content', 'support'] as LegalPolicy['category'][]).map((cat) =>
            grouped[cat].length > 0 ? (
              <optgroup key={cat} label={CATEGORY_LABELS[cat]}>
                {grouped[cat].map((p) => (
                  <option key={p.id} value={p.slug}>
                    {p.title}
                  </option>
                ))}
              </optgroup>
            ) : null
          )}
        </select>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[290px_1fr] print:block">
        {/* Sticky desktop sidebar directory of all 12 legal policies */}
        <aside className="hidden rounded-2xl border border-[#A78BFA]/20 bg-[#160B2C] p-5 lg:sticky lg:top-20 lg:block lg:self-start print:hidden">
          <div className="mb-4 flex items-center gap-2 text-[#E5C158]">
            <ShieldCheck className="h-4 w-4" />
            <span className="text-xs font-semibold">Legal &amp; Policy Center ({policies.length})</span>
          </div>
          <div className="space-y-4">
            {(['privacy', 'commercial', 'content', 'support'] as LegalPolicy['category'][]).map((cat) =>
              grouped[cat].length > 0 ? (
                <div key={cat}>
                  <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#94A3B8]">
                    {CATEGORY_LABELS[cat]}
                  </p>
                  <div className="space-y-1">
                    {grouped[cat].map((p) => {
                      const isActive = p.slug === active.slug;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => onSelectPolicy(p.slug)}
                          className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                            isActive
                              ? 'bg-[#7C3AED] font-semibold text-white'
                              : 'text-[#DDD6FE] hover:bg-[#281450] hover:text-white'
                          }`}
                        >
                          <FileText className="h-3.5 w-3.5 shrink-0 opacity-80" />
                          <span className="truncate">{p.title}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null
            )}
          </div>
        </aside>

        {/* Active Policy Article */}
        <article className="rounded-2xl border border-[#A78BFA]/25 bg-[#160B2C] p-6 sm:p-8 print:border-0 print:bg-white print:p-0 print:text-black">
          <p className="text-xs font-medium text-[#E5C158] print:text-neutral-600">
            {CATEGORY_LABELS[active.category]} · Version {active.version}
          </p>
          <h1 className="mt-1.5 font-display text-3xl font-extrabold text-white print:text-black">{active.title}</h1>
          <p className="mt-2 text-sm text-[#C4B5FD] print:text-neutral-700">{active.summary}</p>
          <div className="mt-4 flex flex-wrap gap-4 border-b border-[#A78BFA]/15 pb-4 text-xs text-[#94A3B8] print:border-neutral-300 print:text-neutral-600">
            <span>
              Effective date: <strong className="text-[#DDD6FE] print:text-black">{active.effectiveDate}</strong>
            </span>
            <span>
              Last updated: <strong className="text-[#DDD6FE] print:text-black">{formatKampalaDateTime(active.updatedAt)}</strong>
            </span>
          </div>

          <div className="mt-6">{renderStructuredPolicy(active.content)}</div>

          {active.slug === 'advertising-promotional-policy' && onOpenAdvertise && (
            <div className="mt-7 rounded-xl border border-[#D4AF37]/40 bg-[#2A1052] p-4 print:hidden">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-white">Ready to promote your business on vjemma.site?</p>
                  <p className="mt-0.5 text-xs text-[#DDD6FE]">Submit your banner booking enquiry for UGX 15,000 per week.</p>
                </div>
                <button
                  type="button"
                  onClick={onOpenAdvertise}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#D4AF37] px-4 py-2 text-xs font-bold text-[#0D061A] transition hover:bg-[#E5C158]"
                >
                  <Megaphone className="h-3.5 w-3.5" />
                  Open Advertising Booking Form
                </button>
              </div>
            </div>
          )}

          <div className="mt-8 rounded-xl border border-[#E5C158]/25 bg-[#0D061A] p-4 text-xs text-[#DDD6FE] print:border-neutral-300 print:bg-neutral-50 print:text-neutral-800">
            <p className="font-semibold text-[#E5C158] print:text-black">Questions about this policy?</p>
            <p className="mt-1">
              Contact VJ Emma True Light Production at{' '}
              <a href={`mailto:${supportEmail}`} className="text-white underline hover:text-[#E5C158] print:text-black">
                {supportEmail}
              </a>{' '}
              or WhatsApp/Call <strong className="text-white print:text-black">{supportPhone}</strong>
              {secondarySupportPhone ? (
                <>
                  {' '}
                  / <strong className="text-white print:text-black">{secondarySupportPhone}</strong>
                </>
              ) : null}
              .
            </p>
          </div>
        </article>
      </div>
    </div>
  );
}

