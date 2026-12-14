import { useLocation, useNavigate } from 'react-router-dom';

// A back arrow that goes to the page you were actually on (Keeley, 2026-12-14: "I want it to be
// where it goes to like literally the last page not a main menu page"). Only when there's no earlier
// page in the app (opened from a link or a fresh tab) does it go to the fallback page instead.
export default function BackButton({ fallback, fallbackLabel, className = 'link-button', style }) {
  const navigate = useNavigate();
  const location = useLocation();
  const hasHistory = location.key !== 'default';
  return (
    <button type="button" className={className} style={style} onClick={() => (hasHistory ? navigate(-1) : navigate(fallback))}>
      &larr; {hasHistory ? 'Back' : fallbackLabel}
    </button>
  );
}
