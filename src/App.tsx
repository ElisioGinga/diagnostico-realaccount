import { useEffect, useState } from 'react';
import { LeadForm } from './components/LeadForm.tsx';
import { TeamConsole } from './components/TeamConsole.tsx';

function isTeamRoute(): boolean {
  return (
    window.location.pathname === '/equipa' ||
    window.location.pathname === '/equipa/' ||
    window.location.hash === '#equipa'
  );
}

export default function App() {
  const [view, setView] = useState<'form' | 'team'>(() =>
    isTeamRoute() ? 'team' : 'form'
  );

  useEffect(() => {
    const syncRoute = () => {
      setView(isTeamRoute() ? 'team' : 'form');
    };
    window.addEventListener('hashchange', syncRoute);
    window.addEventListener('popstate', syncRoute);
    return () => {
      window.removeEventListener('hashchange', syncRoute);
      window.removeEventListener('popstate', syncRoute);
    };
  }, []);

  const openLeadForm = () => {
    window.history.replaceState(null, '', '/');
    setView('form');
    window.scrollTo({ top: 0 });
  };

  if (view === 'team') {
    return <TeamConsole onBackToForm={openLeadForm} />;
  }

  return <LeadForm />;
}
