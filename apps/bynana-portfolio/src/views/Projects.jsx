import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import Seo from '../components/Seo';
import '../styles/pages/Projects.css';
import { projects } from '../content/projectsPage';

function ProjectVisual({ project }) {
  const [hasError, setHasError] = useState(false);
  const showPlaceholder = !project.image || hasError;

  if (showPlaceholder) {
    return (
      <div className="projects-marquee__visual" aria-hidden="true">
        <div className="projects-marquee__placeholder">
          <div>
            <strong>Add project image</strong>
            <span>{project.title}</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="projects-marquee__visual" aria-hidden="true">
      <img
        className="projects-marquee__image"
        src={project.image}
        alt=""
        loading="lazy"
        onError={() => setHasError(true)}
      />
      <div className="projects-marquee__hover-frame">
        <img className="projects-marquee__hover-image" src={project.image} alt="" loading="lazy" />
      </div>
    </div>
  );
}

const ProjectCard = ({ project, clone = false }) => {
  const { title, href, badge, external, cta } = project;
  const LinkComponent = external ? 'a' : Link;
  const linkProps = external
    ? { href, target: '_blank', rel: 'noreferrer noopener' }
    : { to: href };

  return (
    <li className="projects-marquee__item" role={clone ? undefined : 'listitem'}>
      <LinkComponent
        className="projects-marquee__link"
        {...linkProps}
        aria-label={clone ? undefined : `${title} - ${cta}`}
        tabIndex={clone ? -1 : undefined}
      >
        <ProjectVisual project={project} />
        <div className="projects-marquee__caption">
          <span className="projects-marquee__title">{title}</span>
          {badge && <span className="projects-marquee__badge">{badge}</span>}
        </div>
      </LinkComponent>
    </li>
  );
};

const ProjectMarquee = () => (
  <section className="projects-marquee" aria-label="Featured projects carousel" data-scroll-reveal="fadeInUp">
    <div className="projects-marquee__track">
      <ul className="projects-marquee__group">
        {projects.map((project) => (
          <ProjectCard key={`primary-${project.title}`} project={project} />
        ))}
      </ul>
      <ul className="projects-marquee__group projects-marquee__group--clone" aria-hidden="true">
        {projects.map((project) => (
          <ProjectCard key={`clone-${project.title}`} project={project} clone />
        ))}
      </ul>
    </div>
  </section>
);

const ProjectsContent = () => (
  <div className="projects-showcase">

    <div className="projects-showcase__center">
      <h1 className="projects-showcase__count">[{projects.length} FEATURED PROJECTS]</h1>
    </div>
    
    <ProjectMarquee />
  </div>
);

function Projects({ embedded = false, sectionId }) {
  const WrapperTag = embedded ? 'section' : 'main';

  return (
    <>
      <WrapperTag
        id={sectionId || (!embedded ? 'main-content' : undefined)}
        tabIndex={!embedded ? '-1' : undefined}
        className="projects-page"
      >
        {!embedded && (
          <Seo
            title="Projects | By Nana"
            description="Selected case studies by Nana Aba across ERP systems, internal tools, and product engineering."
            path="/projects"
          />
        )}

        <ProjectsContent />
      </WrapperTag>
    </>
  );
}

export default Projects;
