import { ArrowLeft, ExternalLink, Spade } from "lucide-react";

const pages = [
  { path: "/privacy", title: "Privacy Policy" },
  { path: "/about", title: "About" },
  { path: "/terms", title: "Terms" },
  { path: "/contact", title: "Contact" },
] as const;

export function sitePageFromPath(pathname: string) {
  const path = pathname.replace(/\/$/, "");
  return pages.find((page) => page.path === path);
}

type SitePage = (typeof pages)[number];

const content = {
  "/privacy": (
    <>
      <p>This policy explains how River, a free poker learning tool, uses browser storage and how advertising may work on this site.</p>
      <section>
        <h2>App data and browser storage</h2>
        <p>River uses local browser storage to keep your table state, preferences, saved hands, session notes, and study progress on this device. Clearing the site’s browser data removes those records. If you choose to share a study spot or pack, the link contains hand details that anyone with the link can see.</p>
      </section>
      <section>
        <h2>Google AdSense and third-party cookies</h2>
        <p>River uses Google AdSense to display advertising. Third-party vendors, including Google, use cookies to serve ads based on your prior visits to River or other websites. Google’s use of advertising cookies enables it and its partners to serve ads based on those visits. Learn more about <a href="https://policies.google.com/technologies/partner-sites">how Google uses information from sites that use its services</a>.</p>
        <p>You can opt out of Google’s personalized advertising through <a href="https://www.google.com/settings/ads">Google Ads Settings</a>. To opt out of personalized advertising from other participating vendors, visit <a href="https://www.aboutads.info/choices/">YourAdChoices</a>. You can also manage or block cookies in your browser settings.</p>
      </section>
      <section>
        <h2>Privacy questions</h2>
        <p>See the <a href="/contact">Contact page</a> to get in touch about this policy.</p>
      </section>
    </>
  ),
  "/about": (
    <>
      <p>River is a free educational companion for learning poker math and studying decisions. It does not offer real-money gambling or wagering.</p>
      <section>
        <h2>Study one decision at a time</h2>
        <p>Set up a practice hand with your cards, the board, and the pot. River calculates hand equity, shows pot odds, and lets you see how changing the cards or assumptions can affect a decision.</p>
      </section>
      <section>
        <h2>Build a practice routine</h2>
        <p>Use the Live Table to work through a hand, save spots to review later, or test what you’ve learned with the Daily Trainer and Playbook.</p>
      </section>
    </>
  ),
  "/terms": (
    <>
      <p>River is free to use for education and practice. It does not accept bets, handle payments, or offer real-money gambling or wagering.</p>
      <section>
        <h2>Estimates, not guarantees</h2>
        <p>Equity calculations and suggested actions depend on the cards, ranges, and other assumptions you enter. They are study aids, not guarantees of any result or financial advice. River is provided as is.</p>
      </section>
      <section>
        <h2>Use only where permitted</h2>
        <p>Follow applicable laws and the rules of any venue or platform you use. Use River away from play if outside assistance is not allowed.</p>
      </section>
    </>
  ),
  "/contact": (
    <>
      <p>For feedback, support, or privacy questions about River, email the maintainer at <a href="mailto:mayankpadia50@gmail.com">mayankpadia50@gmail.com</a>.</p>
      <section>
        <h2>Report a bug</h2>
        <p>You can also <a href="https://github.com/mynk322/poker-copilot-ios/issues">report a bug on GitHub</a>. A description of what happened and your browser and device are helpful. Please leave out personal details and private hand or session data.</p>
      </section>
    </>
  ),
};

export function SiteFooter({ current }: { current?: SitePage["path"] }) {
  return (
    <footer className="site-footer">
      <p><Spade size={12} fill="currentColor" aria-hidden="true" /> A free poker study companion.</p>
      <nav className="site-footer-links" aria-label="Site information">
        {pages.map(({ path, title }) => (
          <a href={path} aria-current={current === path ? "page" : undefined} key={path}>{title}</a>
        ))}
        {!current && (
          <a href="https://app.devin.ai/sessions/65105d85d9ca41249b627d8e9521af4c" target="_blank" rel="noreferrer">
            Request changes <ExternalLink size={11} aria-hidden="true" />
          </a>
        )}
      </nav>
    </footer>
  );
}

export function SiteInfo({ page }: { page: SitePage }) {
  return (
    <>
      <header className="site-header">
        <div className="header-inner">
          <a className="brand info-brand" href="/" aria-label="River home">
            <Spade size={25} fill="currentColor" strokeWidth={1} aria-hidden="true" />
            <span>river<span className="brand-dot">.</span></span>
            <small>POKER COPILOT</small>
          </a>
        </div>
      </header>
      <div className="main-content">
        <main className="site-info">
          <a className="site-info-back" href="/"><ArrowLeft size={16} aria-hidden="true" /> Back to River</a>
          <h1>{page.title}</h1>
          {content[page.path]}
        </main>
        <SiteFooter current={page.path} />
      </div>
    </>
  );
}
