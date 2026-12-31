import React from 'react';
import { Link } from 'react-router-dom';
import { HiArrowUpRight } from 'react-icons/hi2';
import ExploreMore from '../components/ExploreMore';
import '../styles/pages/About.css';
import { SERVICES, STACK_COLUMNS, BLOG_POSTS, PROJECTS, SKILLS, CERTIFICATES, EDUCATION, ABOUT_CLARITY, ABOUT_ROWS } from '../content/about';

// The lists an About row can name.
const LISTS = {
  blogPosts: BLOG_POSTS,
  certificates: CERTIFICATES,
  education: EDUCATION,
  projects: PROJECTS,
  services: SERVICES,
  skills: SKILLS,
  stackColumns: STACK_COLUMNS,
};

function AboutRow({ row: { contentList, sideList, ...fields } }) {
  const row = {
    ...fields,
    content: contentList ? LISTS[contentList] : fields.content,
    sideContent: sideList ? LISTS[sideList] : fields.sideContent,
  };
  return (
    <article className="about-hero__row" data-scroll-reveal="fadeInUp">
      <p className="about-hero__label">{row.label}</p>

      <div className="about-hero__content">
        {row.contentType === 'list' ? (
          <ul>
            {row.content.map((item) => (
              <li key={`${row.label}-${item}`}>{item}</li>
            ))}
          </ul>
        ) : null}

        {row.contentType === 'links' ? (
          <ul className="about-hero__links about-hero__blog-links">
            {row.content.map((item) => (
              <li key={`${row.label}-${item}`}>
                <Link to="/blog">
                  <span>{item}</span>
                  <HiArrowUpRight size={14} aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        ) : null}

        {row.contentType === 'projectLinks' ? (
          <ul className="about-hero__links about-hero__project-links">
            {row.content.map((item) => (
              <li key={`${row.label}-${item.href}`}>
                <Link to={item.href}>{item.label}</Link>
              </li>
            ))}
          </ul>
        ) : null}

        {!row.contentType ? <p>{row.content}</p> : null}
      </div>

      <aside className="about-hero__side">
        {row.sideTitle ? <h3>{row.sideTitle}</h3> : null}

        {row.sideType === 'list' ? (
          <ul>
            {row.sideContent.map((item) => (
              <li key={`${row.label}-side-${item}`}>{item}</li>
            ))}
          </ul>
        ) : null}

        {row.sideType === 'stack' ? (
          <div className="about-hero__stack">
            {row.sideContent.map((column, columnIndex) => (
              <ul key={`${row.label}-stack-${columnIndex}`}>
                {column.map((item) => (
                  <li key={`${row.label}-stack-${item}`}>{item}</li>
                ))}
              </ul>
            ))}
          </div>
        ) : null}
      </aside>
    </article>
  );
}

function AboutContent() {
  const centerLines = Array.isArray(ABOUT_CLARITY.centerLine)
    ? ABOUT_CLARITY.centerLine
    : String(ABOUT_CLARITY.centerLine)
        .split('\n')
        .filter(Boolean);

  return (
    <div className="about-shell">
      <header className="about-hero" aria-label="About page introduction">
        <div className="about-hero__layout">
          <aside className="about-hero__profile" data-scroll-reveal="fadeInUp">
            <div className="about-hero__portrait">
              <img src="/imgs/IMG_5131.JPG" alt="Nana Aba Ackah portrait" loading="lazy" />
            </div>

            <div className="about-hero__profile-meta">
              <h1>Nana Aba Ackah</h1>
              <p>Business Analyst & Product Engineer</p>
              <p>[NOW]</p>
              <p>Accra, Ghana</p>
            </div>
          </aside>

          <div className="about-hero__rows">
            {ABOUT_ROWS.map((row) => (
              <AboutRow key={row.label} row={row} />
            ))}
          </div>
        </div>
      </header>

      <section className="about-clarity" aria-label="About clarity statement" data-scroll-reveal="fadeInUp">
        <div className="about-clarity__stage">
          <h2 className="about-clarity__left" aria-label={ABOUT_CLARITY.leftLines.join(' ')}>
            {ABOUT_CLARITY.leftLines.map((line, index) => (
              <span key={`clarity-left-${index}`}>{line}</span>
            ))}
          </h2>

          <Link className="about-clarity__center about-clarity__center-link" to="/contact" aria-label="Go to contact page">
            {centerLines.map((line, index) => (
              <span key={`clarity-center-${index}`}>{line}</span>
            ))}
          </Link>

          <p className="about-clarity__right">
            <span>{ABOUT_CLARITY.rightTop}</span>
            <span>{ABOUT_CLARITY.rightBottom}</span>
          </p>
        </div>
      </section>
    </div>
  );
}

function About({ embedded = false, sectionId }) {
  const WrapperTag = embedded ? 'section' : 'main';
  const wrapperClassName = `about-page${embedded ? ' about-page--embedded' : ''}`;

  return (
    <>
      <WrapperTag
        id={sectionId || (!embedded ? 'main-content' : undefined)}
        tabIndex={!embedded ? '-1' : undefined}
        className={wrapperClassName}
      >
        <AboutContent />
      </WrapperTag>
    </>
  );
}

export default About;
