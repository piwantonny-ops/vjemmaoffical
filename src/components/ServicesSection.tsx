import { CheckCircle2, FileSpreadsheet, Headphones, MessageCircle, Monitor, Video } from 'lucide-react';
import type { BusinessService } from '../types';

interface ServicesSectionProps {
  services: BusinessService[];
  supportPhone: string;
  secondarySupportPhone?: string;
  supportEmail: string;
  standalone?: boolean;
  onBackHome?: () => void;
}

const SERVICE_ICONS: Record<string, typeof Headphones> = {
  'audio-production': Headphones,
  'video-production': Video,
  'computer-training': Monitor,
  'secretarial-services': FileSpreadsheet,
};

export function ServicesSection({
  services,
  supportPhone,
  secondarySupportPhone,
  supportEmail,
  standalone = false,
  onBackHome,
}: ServicesSectionProps) {
  if (services.length === 0) return null;

  const digits = supportPhone.replace(/[^\d]/g, '').replace(/^0/, '256');
  const secondDigits = secondarySupportPhone
    ? secondarySupportPhone.replace(/[^\d]/g, '').replace(/^0/, '256')
    : '';

  return (
    <section id="services" className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
      {standalone && onBackHome && (
        <button
          type="button"
          onClick={onBackHome}
          className="mb-5 text-xs font-medium text-[#C4B5FD] hover:text-white"
        >
          ← Back to Movies &amp; Home
        </button>
      )}
      <div className="mb-8 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-medium text-[#E5C158]">VJ Emma Studio &amp; Business Hub</p>
          <h2 className="mt-1 font-display text-3xl font-bold text-white">
            Professional Production, Training &amp; Office Services
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-[#C4B5FD]">
            Beyond streaming Luo-translated movies, VJ Emma True Light Production offers trusted studio and business support in Uganda.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href={`https://wa.me/${digits}?text=${encodeURIComponent('Hello VJ Emma True Light Production, I would like to inquire about your studio/business services.')}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-xl bg-[#7C3AED] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#6D28D9] whitespace-nowrap shrink-0"
          >
            <MessageCircle className="h-4 w-4 text-[#E5C158]" />
            Main {supportPhone}
          </a>
          {secondarySupportPhone && secondDigits && (
            <a
              href={`https://wa.me/${secondDigits}?text=${encodeURIComponent('Hello VJ Emma True Light Production, I would like to inquire about your studio/business services.')}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-xl border border-[#D4AF37]/40 bg-[#160B2C] px-4 py-2.5 text-xs font-semibold text-[#F3D98B] hover:bg-[#281450] whitespace-nowrap shrink-0"
            >
              <MessageCircle className="h-4 w-4 text-[#E5C158]" />
              Line 2 {secondarySupportPhone}
            </a>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        {services.map((srv) => {
          const Icon = SERVICE_ICONS[srv.slug] || Headphones;
          const waText = encodeURIComponent(`Hello VJ Emma True Light Production, I am interested in ${srv.title}.`);
          return (
            <div
              key={srv.id}
              className="flex flex-col justify-between rounded-2xl border border-[#A78BFA]/20 bg-[#160B2C] p-6 transition-colors hover:border-[#E5C158]/45"
            >
              <div>
                <div className="flex items-start gap-3.5">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#281450] text-[#E5C158]">
                    <Icon className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="font-display text-xl font-bold text-white">{srv.title}</h3>
                    <p className="mt-0.5 text-xs text-[#E5C158]">{srv.tagline}</p>
                  </div>
                </div>
                <p className="mt-4 text-sm leading-relaxed text-[#DDD6FE]">{srv.description}</p>
                <ul className="mt-4 space-y-1.5 text-xs text-[#CBD5E1]">
                  {srv.highlights.map((item, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#A78BFA]" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[#A78BFA]/15 pt-4 text-xs">
                <div className="text-[#94A3B8]">
                  <p className="text-[#DDD6FE]">{srv.pricingNote}</p>
                  <p>{srv.turnaround}</p>
                </div>
                <div className="flex gap-2">
                  <a
                    href={`mailto:${supportEmail}?subject=${encodeURIComponent(`Service Inquiry: ${srv.title}`)}`}
                    className="rounded-lg border border-[#A78BFA]/30 px-3 py-2 text-[#DDD6FE] hover:bg-[#281450]"
                  >
                    Email
                  </a>
                  <a
                    href={`https://wa.me/${digits}?text=${waText}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-lg bg-[#D4AF37] px-3.5 py-2 font-semibold text-[#0D061A] hover:bg-[#E5C158]"
                  >
                    {srv.contactCta}
                  </a>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
