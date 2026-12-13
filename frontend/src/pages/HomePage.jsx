import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Bus,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  FilePlus2,
  HeartHandshake,
  HelpCircle,
  Info,
  Mail,
  MapPin,
  Mic,
  PhoneCall,
  Route,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import heroBusVisual from '../assets/images/tn-bus-hero.jpg';
import supportBusVisual from '../assets/images/tn-bus-support.jpg';
import communityOutreachBus from '../assets/images/community-outreach-bus.jpg';
import communityOutreachPortrait from '../assets/images/community-outreach-portrait.jpg';
import { useToast } from '../context/ToastContext';
import { useVoiceAssistant } from '../context/VoiceAssistantContext';
import { useTranslation } from '../i18n/useTranslation';
import { useAnimatedCounter } from '../hooks/useAnimatedCounter';
import { useRevealOnScroll } from '../hooks/useRevealOnScroll';
import { complaintService } from '../services/complaintService';
import {
  Alert,
  Button,
  Card,
  FaqAccordion,
  Input,
  StatCard,
} from '../components/ui';
import { VoiceAssistButton } from '../features/voice/VoiceAssistButton';
import { COMPLAINT_CATEGORY_IDS } from '../data/homepageContent';
import './HomePage.css';

function RevealSection({ id, className = '', ariaLabelledBy, children }) {
  const { ref, isVisible } = useRevealOnScroll();
  return (
    <section
      id={id}
      ref={ref}
      aria-labelledby={ariaLabelledBy}
      className={`reveal-section ${isVisible ? 'reveal-section--visible' : ''} ${className}`}
    >
      {children}
    </section>
  );
}

function AnimatedStatCard({ label, targetValue, trend, trendTone, icon, helper }) {
  const animatedValue = useAnimatedCounter(targetValue, 750, targetValue > 0);
  return (
    <StatCard
      label={label}
      value={animatedValue}
      trend={trend}
      trendTone={trendTone}
      icon={icon}
      helper={helper}
    />
  );
}

export function HomePage() {
  const { isTamil, t, tData } = useTranslation();
  const { openAssistant } = useVoiceAssistant();
  const { showToast } = useToast();
  const location = useLocation();
  const [stats, setStats] = useState(null);
  const [contactForm, setContactForm] = useState({ name: '', email: '', message: '' });

  useEffect(() => {
    if (location.hash) {
      const el = document.getElementById(location.hash.replace('#', ''));
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  }, [location.hash]);

  useEffect(() => {
    let active = true;
    complaintService
      .getPublicStats()
      .then((res) => {
        if (active && res?.data) {
          setStats(res.data);
        }
      })
      .catch(() => {
        if (active) setStats(null);
      });

    return () => {
      active = false;
    };
  }, []);

  const hasActualStats = Boolean(stats && stats.has_data && stats.total_complaints > 0);
  const principles = tData('home.principles') || [];
  const whyCards = tData('home.whyCards') || [];
  const workflowSteps = tData('home.workflowSteps') || [];
  const faqItems = tData('home.faqItems') || [];

  const handleLearnMore = () => {
    const target = document.getElementById('about');
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleContactSubmit = (event) => {
    event.preventDefault();
    if (!contactForm.name.trim() || !contactForm.email.includes('@') || contactForm.message.trim().length < 5) {
      showToast({
        variant: 'warning',
        title: t('home.contactWarnTitle'),
        message: t('home.contactWarnBody'),
      });
      return;
    }

    showToast({
      variant: 'success',
      title: t('home.contactSuccessTitle'),
      message: t('home.contactSuccessBody'),
    });
    setContactForm({ name: '', email: '', message: '' });
  };

  return (
    <div className="home-page">
      {/* 1. HERO SECTION */}
      <section className="hero-section" aria-labelledby="hero-heading">
        <div className="container hero-grid">
          <div className="hero-content">
            <div className="hero-eyebrow">
              <ShieldCheck size={16} aria-hidden="true" />
              <span>{t('home.heroEyebrow')}</span>
            </div>

            <h1 id="hero-heading" className="hero-title">
              {t('home.heroHeadline')}
            </h1>
            <p className={`hero-bilingual-sub ${isTamil ? '' : 'tamil-text'}`}>
              {t('home.heroSecondaryLine')}
            </p>

            <p className="hero-subtitle">{t('home.heroSupporting')}</p>

            <div className="hero-cta-group">
              <Link to="/complaints" className="no-underline">
                <Button variant="accent" size="lg" leftIcon={<FilePlus2 size={20} />}>
                  {t('home.ctaRegister')}
                </Button>
              </Link>
              <Link to="/track" className="no-underline">
                <Button variant="primary" size="lg" leftIcon={<Search size={20} />}>
                  {t('home.ctaTrack')}
                </Button>
              </Link>
              <Button variant="outline" size="lg" onClick={handleLearnMore} rightIcon={<ArrowRight size={18} />}>
                {t('home.ctaLearnMore')}
              </Button>
            </div>

            <div className="hero-meta-row">
              <VoiceAssistButton
                text={`${t('home.heroHeadline')}. ${t('home.heroSupporting')}`}
                label={t('home.listenHero')}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                leftIcon={<Mic size={15} />}
                onClick={openAssistant}
              >
                {t('voiceAssistant.fabLabel')}
              </Button>
              <span className="hero-meta-pill">
                <Mic size={15} aria-hidden="true" /> {t('home.bilingualPill')}
              </span>
              <span className="hero-meta-pill">
                <Info size={15} aria-hidden="true" /> {t('home.disclaimerPill')}
              </span>
            </div>
          </div>

          <div className="hero-visual-stack">
            <figure className="visual-card visual-card--hero">
              <img
                src={heroBusVisual}
                alt={t('home.heroVisualCaption')}
                className="visual-card__img"
              />
              <figcaption className="visual-card__caption">
                <strong>{t('home.heroVisualTitle')}</strong> — {t('home.heroVisualCaption')}
              </figcaption>
            </figure>

            <figure className="visual-card visual-card--support">
              <img
                src={supportBusVisual}
                alt={t('home.supportVisualCaption')}
                className="visual-card__img"
              />
              <figcaption className="visual-card__caption">
                <strong>{t('home.supportVisualTitle')}</strong> — {t('home.supportVisualCaption')}
              </figcaption>
            </figure>
          </div>
        </div>
      </section>

      {/* 2. ABOUT THE PLATFORM */}
      <RevealSection id="about" className="section container" ariaLabelledBy="about-heading">
        <div className="about-grid">
          <div className="stack-md">
            <p className="section-eyebrow">{t('home.aboutEyebrow')}</p>
            <h2 id="about-heading">{t('home.aboutTitle')}</h2>
            <p>{t('home.aboutBody')}</p>
            <Alert variant="info" title={t('home.aboutAlertTitle')}>
              {t('home.aboutAlertBody')}
            </Alert>
          </div>

          <Card
            variant="soft"
            title={t('home.principlesTitle')}
            subtitle={t('home.principlesSubtitle')}
          >
            <ul className="checklist">
              {principles.map((item) => (
                <li key={item}>
                  <CheckCircle2 size={18} aria-hidden="true" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </RevealSection>

      {/* 2B. COMMUNITY OUTREACH PHOTO SHOWCASE */}
      <RevealSection
        id="community-showcase"
        className="community-showcase-band"
        ariaLabelledBy="community-gallery-heading"
      >
        <div className="container">
          <div className="stack-xs">
            <p className="section-eyebrow">{t('home.communityGalleryEyebrow')}</p>
            <h2 id="community-gallery-heading" style={{ margin: 0 }}>
              {t('home.communityGalleryTitle')}
            </h2>
            <p className="community-showcase__sub">{t('home.communityGallerySubtitle')}</p>
          </div>

          <div className="community-showcase__grid">
            <figure className="community-photo-card">
              <img
                src={communityOutreachBus}
                alt={t('home.communityPhoto1Caption')}
                className="community-photo-card__img"
              />
              <figcaption className="community-photo-card__caption">
                <strong>{t('home.communityPhoto1Title')}</strong>
                <span>{t('home.communityPhoto1Caption')}</span>
              </figcaption>
            </figure>

            <figure className="community-photo-card community-photo-card--portrait">
              <img
                src={communityOutreachPortrait}
                alt={t('home.communityPhoto2Caption')}
                className="community-photo-card__img"
              />
              <figcaption className="community-photo-card__caption">
                <strong>{t('home.communityPhoto2Title')}</strong>
                <span>{t('home.communityPhoto2Caption')}</span>
              </figcaption>
            </figure>
          </div>
        </div>
      </RevealSection>

      {/* 3. WHY THIS PLATFORM MATTERS */}
      <RevealSection id="why-it-matters" className="section section--tinted" ariaLabelledBy="why-heading">
        <div className="container">
          <div className="section-intro">
            <p className="section-eyebrow">{t('home.whyEyebrow')}</p>
            <h2 id="why-heading">{t('home.whyTitle')}</h2>
          </div>

          <div className="grid-3">
            {whyCards.map((card) => (
              <Card key={card.title} title={card.title} subtitle={card.subtitle}>
                <p style={{ margin: 0 }}>{card.body}</p>
              </Card>
            ))}
          </div>
        </div>
      </RevealSection>

      {/* 4. HOW COMPLAINT REGISTRATION WORKS */}
      <RevealSection id="how-it-works" className="section container" ariaLabelledBy="workflow-heading">
        <div className="section-intro">
          <p className="section-eyebrow">{t('home.workflowEyebrow')}</p>
          <h2 id="workflow-heading">{t('home.workflowTitle')}</h2>
        </div>

        <div className="grid-4">
          {workflowSteps.map((item) => (
            <article key={item.step} className="workflow-card">
              <span className="workflow-card__num">{item.step}</span>
              <h3 className="workflow-card__title">{item.title}</h3>
              <p className="workflow-card__desc">{item.desc}</p>
            </article>
          ))}
        </div>
      </RevealSection>

      {/* 5. COMMON COMPLAINT CATEGORIES */}
      <RevealSection id="categories" className="section section--tinted" ariaLabelledBy="categories-heading">
        <div className="container">
          <div className="section-header-row">
            <div>
              <p className="section-eyebrow">{t('home.categoriesEyebrow')}</p>
              <h2 id="categories-heading" className="section-heading">
                {t('home.categoriesTitle')}
              </h2>
            </div>
            <Link to="/complaints" className="no-underline">
              <Button variant="primary" size="sm" rightIcon={<ArrowRight size={16} />}>
                {t('home.openComplaintForm')}
              </Button>
            </Link>
          </div>

          <div className="grid-3">
            {COMPLAINT_CATEGORY_IDS.map((catId) => (
              <Card
                key={catId}
                title={t(`categories.${catId}.title`)}
                subtitle={t(`categories.${catId}.subtitle`)}
                footer={
                  <Link to={`/complaints?category=${catId}`} className="category-card__link">
                    <span>{t('home.reportThisIssue')}</span>
                    <ArrowRight size={15} aria-hidden="true" />
                  </Link>
                }
              >
                <p style={{ margin: 0 }}>{t(`categories.${catId}.desc`)}</p>
              </Card>
            ))}
          </div>
        </div>
      </RevealSection>

      {/* 6. PASSENGER AWARENESS INFORMATION */}
      <RevealSection id="awareness" className="section container" ariaLabelledBy="awareness-heading">
        <div className="awareness-banner">
          <div className="stack-md">
            <p className="section-eyebrow">{t('home.awarenessEyebrow')}</p>
            <h2 id="awareness-heading">{t('home.awarenessTitle')}</h2>
            <p>{t('home.awarenessBody')}</p>
            <div className="cluster">
              <Link to="/rights" className="no-underline">
                <Button variant="primary" leftIcon={<HeartHandshake size={18} />}>
                  {t('home.awarenessCta')}
                </Button>
              </Link>
            </div>
          </div>

          <div className="helpline-panel">
            <h3>{t('home.helplinesHeading')}</h3>
            <div className="helpline-tiles">
              <div className="helpline-tile">
                <PhoneCall size={20} aria-hidden="true" />
                <div>
                  <strong>181</strong>
                  <span>{t('home.helplineWomen')}</span>
                </div>
              </div>
              <div className="helpline-tile">
                <ShieldAlert size={20} aria-hidden="true" />
                <div>
                  <strong>1091</strong>
                  <span>{t('home.helplinePolice')}</span>
                </div>
              </div>
              <div className="helpline-tile">
                <AlertTriangle size={20} aria-hidden="true" />
                <div>
                  <strong>112</strong>
                  <span>{t('home.helplineEmergency')}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </RevealSection>

      {/* 7. PUBLIC COMPLAINT STATISTICS (ONLY WHEN ACTUAL DATA EXISTS) */}
      <RevealSection id="statistics" className="section section--tinted" ariaLabelledBy="stats-heading">
        <div className="container">
          <div className="section-intro">
            <p className="section-eyebrow">{t('home.statsEyebrow')}</p>
            <h2 id="stats-heading">{t('home.statsTitle')}</h2>
            <p>{t('home.statsSubtitle')}</p>
          </div>

          {hasActualStats ? (
            <div className="grid-4">
              <AnimatedStatCard
                label={t('home.statsCards.total')}
                targetValue={stats.total_complaints}
                trend={t('home.statsCards.totalTrend')}
                icon={ClipboardCheck}
                helper={t('home.statsCards.totalHelper')}
              />
              <AnimatedStatCard
                label={t('home.statsCards.resolved')}
                targetValue={stats.resolved_count}
                trend={t('home.statsCards.resolvedTrend')}
                icon={CheckCircle2}
                helper={t('home.statsCards.resolvedHelper')}
              />
              <AnimatedStatCard
                label={t('home.statsCards.active')}
                targetValue={stats.active_count}
                trend={t('home.statsCards.activeTrend')}
                trendTone="accent"
                icon={Bus}
                helper={t('home.statsCards.activeHelper')}
              />
              <AnimatedStatCard
                label={t('home.statsCards.routes')}
                targetValue={stats.routes_covered}
                trend={t('home.statsCards.routesTrend')}
                icon={Route}
                helper={t('home.statsCards.routesHelper')}
              />
            </div>
          ) : (
            <Alert variant="info" title={t('home.noStatsTitle')}>
              {t('home.noStatsBody')}
            </Alert>
          )}
        </div>
      </RevealSection>

      {/* 8. FREQUENTLY ASKED QUESTIONS */}
      <RevealSection id="faq" className="section container" ariaLabelledBy="faq-heading">
        <div className="section-intro">
          <p className="section-eyebrow">{t('home.faqEyebrow')}</p>
          <h2 id="faq-heading">
            <span className="cluster">
              <HelpCircle size={26} color="var(--color-primary)" aria-hidden="true" />
              <span>{t('home.faqTitle')}</span>
            </span>
          </h2>
        </div>

        <FaqAccordion items={faqItems} />
      </RevealSection>

      {/* 9. CONTACT AND HELP CENTRE */}
      <RevealSection id="contact" className="section section--tinted" ariaLabelledBy="contact-heading">
        <div className="container">
          <div className="section-intro">
            <p className="section-eyebrow">{t('home.contactEyebrow')}</p>
            <h2 id="contact-heading">{t('home.contactTitle')}</h2>
          </div>

          <div className="grid-2">
            <Card
              title={t('home.helpCentreCardTitle')}
              subtitle={t('home.helpCentreCardSubtitle')}
            >
              <div className="stack-md">
                <div className="contact-detail">
                  <Mail size={18} aria-hidden="true" />
                  <span>{t('home.helpEmail')}</span>
                </div>
                <div className="contact-detail">
                  <MapPin size={18} aria-hidden="true" />
                  <span>{t('home.helpCoverage')}</span>
                </div>
                <div className="contact-detail">
                  <PhoneCall size={18} aria-hidden="true" />
                  <span>{t('home.helpHelplines')}</span>
                </div>

                <div className="official-links-box">
                  <p className="official-links-box__title">{t('home.officialChannelsTitle')}</p>
                  <div className="stack-sm">
                    <a href="https://www.tnstc.in/" target="_blank" rel="noopener noreferrer">
                      {t('home.tnstcLink')}{' '}
                      <ExternalLink size={13} style={{ display: 'inline' }} aria-hidden="true" />
                    </a>
                    <a href="https://cmhelpline.tnega.org/" target="_blank" rel="noopener noreferrer">
                      {t('home.cmHelplineLink')}{' '}
                      <ExternalLink size={13} style={{ display: 'inline' }} aria-hidden="true" />
                    </a>
                  </div>
                </div>
              </div>
            </Card>

            <Card title={t('home.contactFormTitle')}>
              <form onSubmit={handleContactSubmit} className="stack-md" noValidate>
                <Input
                  label={t('home.contactNameLabel')}
                  value={contactForm.name}
                  onChange={(e) => setContactForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder={t('home.contactNamePlaceholder')}
                  required
                />
                <Input
                  label={t('home.contactEmailLabel')}
                  type="email"
                  value={contactForm.email}
                  onChange={(e) => setContactForm((p) => ({ ...p, email: e.target.value }))}
                  placeholder={t('home.contactEmailPlaceholder')}
                  required
                />
                <Input
                  label={t('home.contactMsgLabel')}
                  multiline
                  rows={3}
                  value={contactForm.message}
                  onChange={(e) => setContactForm((p) => ({ ...p, message: e.target.value }))}
                  placeholder={t('home.contactMsgPlaceholder')}
                  required
                />
                <Button type="submit" variant="primary" leftIcon={<Sparkles size={16} />}>
                  {t('home.contactSendBtn')}
                </Button>
              </form>
            </Card>
          </div>
        </div>
      </RevealSection>
    </div>
  );
}
