import { Link } from 'react-router-dom';
import { ExternalLink, PhoneCall, ShieldCheck } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import './Footer.css';

export function Footer() {
  const { t } = useTranslation();

  return (
    <footer className="site-footer">
      <div className="site-footer__notice-strip">
        <div className="container">
          <p className="site-footer__disclaimer">{t('footer.disclaimer')}</p>
        </div>
      </div>

      <div className="container site-footer__grid">
        <div className="site-footer__brand">
          <div className="site-footer__logo">
            <ShieldCheck size={22} aria-hidden="true" />
            <span>{t('brand.title')}</span>
          </div>
          <p className="tamil-text site-footer__tamil">
            {t('brand.tamilTitle')} — {t('brand.tagline')}
          </p>
          <p className="site-footer__desc">{t('footer.brandDesc')}</p>
        </div>

        <div>
          <h3 className="site-footer__heading">{t('footer.platformHeading')}</h3>
          <ul className="site-footer__list">
            <li><Link to="/">{t('nav.home')}</Link></li>
            <li><a href="/#about">{t('nav.about')}</a></li>
            <li><Link to="/complaints">{t('nav.registerComplaint')}</Link></li>
            <li><Link to="/track">{t('nav.trackComplaint')}</Link></li>
            <li><Link to="/rights">{t('nav.awareness')}</Link></li>
            <li><a href="/#contact">{t('nav.contact')}</a></li>
          </ul>
        </div>

        <div>
          <h3 className="site-footer__heading">{t('footer.trustHeading')}</h3>
          <ul className="site-footer__list">
            <li><Link to="/privacy">{t('footer.privacyPolicy')}</Link></li>
            <li><Link to="/terms">{t('footer.termsOfUse')}</Link></li>
            <li><Link to="/evidence-policy">{t('footer.evidencePolicy')}</Link></li>
            <li><Link to="/login">{t('nav.login')}</Link></li>
            <li><Link to="/officer/login">{t('grievance.officerLoginTitle')}</Link></li>
            <li><Link to="/register">{t('nav.register')}</Link></li>
            <li><Link to="/design-system">{t('nav.designSystem')}</Link></li>
          </ul>
        </div>

        <div>
          <h3 className="site-footer__heading">{t('footer.officialHeading')}</h3>
          <ul className="site-footer__helplines">
            <li>
              <PhoneCall size={16} aria-hidden="true" />
              <span>{t('home.helplineWomen')}: <strong>181</strong></span>
            </li>
            <li>
              <PhoneCall size={16} aria-hidden="true" />
              <span>{t('home.helplinePolice')}: <strong>1091</strong></span>
            </li>
            <li>
              <PhoneCall size={16} aria-hidden="true" />
              <span>{t('home.helplineEmergency')}: <strong>112</strong></span>
            </li>
            <li>
              <a
                href="https://www.tnstc.in/"
                target="_blank"
                rel="noopener noreferrer"
                className="site-footer__ext-link"
              >
                <span>{t('home.tnstcLink')}</span>
                <ExternalLink size={13} aria-hidden="true" />
              </a>
            </li>
            <li>
              <a
                href="https://cmhelpline.tnega.org/"
                target="_blank"
                rel="noopener noreferrer"
                className="site-footer__ext-link"
              >
                <span>{t('home.cmHelplineLink')}</span>
                <ExternalLink size={13} aria-hidden="true" />
              </a>
            </li>
          </ul>
        </div>
      </div>

      <div className="site-footer__bottom">
        <div className="container site-footer__bottom-inner">
          <span>{t('footer.copyright', { year: new Date().getFullYear() })}</span>
          <span>{t('footer.accessibilityTag')}</span>
        </div>
      </div>
    </footer>
  );
}
