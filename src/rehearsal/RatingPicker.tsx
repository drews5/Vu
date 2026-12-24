import { ratings, type Rating } from './rating';
import './rating.css';

/** One to five, on a scale from "not ready" to "ready". Pressing the current number clears it. */
export function RatingPicker({ value, song, onChange }: { value: Rating; song: string; onChange: (value: Rating) => void }) {
  return <span className="vu-rating" role="group" aria-label={'How you feel about ' + song} data-value={value}>
    {ratings.map(item => <button key={item} type="button" aria-pressed={value === item} aria-label={item + ' out of 5'}
      onClick={() => onChange(value === item ? 0 : item)}>{item}</button>)}
  </span>;
}
