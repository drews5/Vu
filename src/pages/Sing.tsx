import { useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import { Mail, Video, MapPin, Music2, ArrowDown } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PageTransition, childVariants } from '../components/PageTransition';
import { Seo } from '../components/Seo';
import { contactEmail, submitContactMessage } from '../utils/contact';
import { songPrice, songRequestSubject, songRequestText, type SongRequest } from '../utils/songRequest';
import sing from '../data/sing.json';
import songs from '../data/repertoire.json';
import groupPhoto from '../assets/birthday-group.webp';
import '../styles/sing.css';

const emptyRequest: SongRequest = {
  occasion: '', package: 'video', song: 'Happy Birthday', recipient: '', date: '', plans: '', notes: '',
};

function localToday() {
  const today = new Date();
  return [today.getFullYear(), String(today.getMonth() + 1).padStart(2, '0'), String(today.getDate()).padStart(2, '0')].join('-');
}

export function Sing() {
  const [request, setRequest] = useState<SongRequest>({ ...emptyRequest });
  const [requester, setRequester] = useState({ name: '', email: '' });
  const [status, setStatus] = useState<'idle' | 'sending' | 'success' | 'error'>('idle');
  const live = request.package === 'live';

  function update(field: keyof SongRequest, value: string) {
    setRequest((previous) => ({ ...previous, [field]: value }));
    setStatus('idle');
  }

  const selected = songs.find(song => song.title === request.song);
  const price = songPrice(request);
  async function sendRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (status === 'sending') return;
    setStatus('sending');
    try {
      await submitContactMessage({
        ...requester,
        subject: songRequestSubject(request),
        message: songRequestText(request),
      });
      setStatus('success');
      setRequest({ ...emptyRequest });
      setRequester({ name: '', email: '' });
    } catch {
      setStatus('error');
    }
  }

  return (
    <PageTransition className="vu-sing">
      <Seo title="Send a singing telegram | Vocal U" description={sing.description} path="/sing" noindex
        keywords={['Vocal U birthday songs', 'singing telegrams', 'Minneapolis a cappella']}
        breadcrumbs={[{ name: 'Home', path: '/' }, { name: sing.headline, path: '/sing' }]} />
      <motion.section variants={childVariants} className="sing-hero">
        <div>
          <p className="sing-kicker">Vocal U singing telegrams</p>
          <h1>{sing.headline}</h1>
          <p className="sing-intro">{sing.intro}</p>
          <div className="sing-actions">
            <a className="sing-button" href="#request">Pick a song <ArrowDown size={17} /></a>
            <Link to="/media">Hear us sing</Link>
          </div>
        </div>
        <figure>
          <img src={groupPhoto} alt="Vocal U walking together on the bridge" width={1400} height={933} fetchPriority="high" />
          <figcaption>With love, Vocal U <Music2 size={18} /></figcaption>
        </figure>
      </motion.section>
      <motion.section variants={childVariants} id="request">
        <form onSubmit={sendRequest} aria-label="Song request" aria-busy={status === 'sending'}>
          <fieldset disabled={status === 'sending'} className="sing-columns">
            <div>
              <h2>Video or in person?</h2>
              <div className="sing-delivery">
                {(['video','live'] as const).map(mode => (
                  <label key={mode} className="sing-choice">
                    <input type="radio" name="delivery" checked={request.package === mode} onChange={() => update('package', mode)} />
                    {mode === 'video' ? <Video size={20} /> : <MapPin size={20} />}
                    {mode === 'video' ? 'Video' : 'In person'}
                  </label>
                ))}
              </div>
              <p>{live ? "Tell us where and when you’d like us to sing." : "We’ll send the video to your email."}</p>
              <div className="sing-fields">
                <div className="sing-field-full">
                  <label htmlFor="sing-song">Song</label>
                  <select id="sing-song" name="song" value={request.song} onChange={event => update('song', event.target.value)} aria-describedby="song-credit">
                    <option value="Happy Birthday">Happy Birthday</option>
                    <option value="Birthday Sex">Birthday Sex</option>
                    {songs.map(song => <option key={song.title} value={song.title}>{song.title} · {song.solo}</option>)}
                  </select>
                  <p id="song-credit" aria-live="polite">{selected
                    ? `${selected.artist} · ${selected.solo.includes('&') ? 'Soloists' : 'Soloist'}: ${selected.solo}`
                    : request.song === 'Happy Birthday' ? 'We’ll sing it with their name.' : 'Jeremih'}</p>
                </div>
                  <div className="sing-field-full">
                    <label htmlFor="sing-occasion">Occasion</label>
                    <input id="sing-occasion" value={request.occasion} onChange={event => update('occasion', event.target.value)} maxLength={100} required pattern=".*\S.*" placeholder="Birthday, anniversary, just because…" />
                  </div>
                  <div className="sing-field-full">
                    <label htmlFor="sing-notes">Personal message <span>(optional)</span></label>
                    <textarea id="sing-notes" value={request.notes} onChange={(event) => update('notes', event.target.value)} maxLength={1200} rows={3} placeholder="How to say their name or a message you'd like us to include" />
                  </div>
              </div>
            </div>
            <div className="sing-sheet">
              <h2>Request details</h2>
              <div className="sing-summary" aria-live="polite">
                <strong>{request.song}</strong>
                <span>{live ? 'In person' : 'Video'} · {price || 'Price confirmed by email'}</span>
              </div>
              <div className="sing-fields">
                  <div>
                    <label htmlFor="sing-name">Your name</label>
                    <input id="sing-name" name="name" value={requester.name} onChange={(event) => { setRequester((previous) => ({ ...previous, name: event.target.value })); setStatus('idle'); }} required pattern=".*\S.*" maxLength={100} autoComplete="name" />
                  </div>
                  <div>
                    <label htmlFor="sing-email">Your email</label>
                    <input id="sing-email" name="email" type="email" value={requester.email} onChange={(event) => { setRequester((previous) => ({ ...previous, email: event.target.value })); setStatus('idle'); }} required maxLength={254} autoComplete="email" />
                  </div>
                  <div>
                    <label htmlFor="sing-recipient">Recipient’s name</label>
                    <input id="sing-recipient" value={request.recipient} onChange={(event) => update('recipient', event.target.value)} required pattern=".*\S.*" maxLength={100} autoComplete="off" />
                  </div>
                  <div>
                    <label htmlFor="sing-date">{live ? 'What day?' : 'Video needed by'}</label>
                    <input id="sing-date" type="date" value={request.date} min={localToday()} onChange={(event) => update('date', event.target.value)} required />
                  </div>
                  {live && <>
                    <div className="sing-field-full">
                      <label htmlFor="sing-plans">Where and about what time? <span>(optional)</span></label>
                      <input id="sing-plans" value={request.plans} onChange={(event) => update('plans', event.target.value)} maxLength={500} placeholder="e.g. your dorm lounge, around 7 pm" />
                    </div>
                  </>}
                </div>
                <div className="sing-form-footer">
                  <p id="sing-submit-help">We’ll email you to confirm availability and cost before you pay by Venmo.</p>
                  <button type="submit" className="sing-button" disabled={status === 'sending'} aria-describedby="sing-submit-help"><Mail size={18} aria-hidden="true" /> {status === 'sending' ? 'Sending…' : 'Send song request'}</button>
                  {status === 'success' && <p role="status">Your request has been sent. We'll reply to confirm availability and payment.</p>}
                  {status === 'error' && <p role="alert">We couldn't send your request. Your details are still here. Try again or email <a href={`mailto:${contactEmail}`}>{contactEmail}</a>.</p>}
                </div>
              <p className="sing-support">{sing.support}</p>
            </div>
          </fieldset>
        </form>
      </motion.section>
    </PageTransition>
  );
}
