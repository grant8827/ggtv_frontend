import { useEffect } from 'react'
import { Link } from 'react-router-dom'

const OWNER = 'GG HighTech Pro'
const CONTACT = 'ggtvja@gmail.com'

// The support page the app stores link to (Support URL). It covers the website and every GGTV app.
function SupportPage() {
  useEffect(() => {
    document.title = 'GGTV | Support'
    return () => { document.title = 'GGTV | Live Broadcast' }
  }, [])

  return (
    <main className="page-wrap legal-page">
      <div className="eyebrow">GGTV BROADCAST NETWORK <span> / </span> SUPPORT</div>
      <div className="page-heading">
        <div>
          <h1>Support</h1>
          <p>Help with GGTV on the web, iPhone, Android, Apple TV, Android TV, Fire TV, Roku, Samsung and LG TVs.</p>
        </div>
      </div>

      <article className="legal-body">
        <h2>Contact us</h2>
        <p>
          Questions, problems or feedback? Email <a href={`mailto:${CONTACT}?subject=GGTV%20support`}>{CONTACT}</a>.
          Please tell us which device you watch on (for example iPhone, Apple TV or Roku) and what you see on
          the screen. We usually reply within 2 business days.
        </p>

        <h2>About GGTV</h2>
        <p>
          GGTV (Good Gospel Television) is a free live Christian and gospel television channel run by {OWNER}.
          No account, sign-in or payment is needed: open the app and the channel starts playing.
        </p>

        <h2>Common questions</h2>
        <h3>The channel doesn't play</h3>
        <ul>
          <li>Check that your device is connected to the internet.</li>
          <li>Close the app completely and open it again.</li>
          <li>Make sure the app is updated to the latest version from your app store.</li>
        </ul>

        <h3>The picture stops or keeps buffering</h3>
        <p>
          GGTV is a live stream, so it needs a steady connection. The app reconnects by itself when the
          connection comes back. If it keeps happening, try moving closer to your Wi-Fi router or restarting it.
        </p>

        <h3>The screen says "OFF AIR"</h3>
        <p>
          The channel is briefly between programmes. The app checks again every few seconds and starts playing
          by itself as soon as the channel is back.
        </p>

        <h3>How do I see what's on?</h3>
        <p>
          On a phone, what's playing now and up next is shown under the video. On a TV, press OK or any
          arrow key on the remote to show the information bar.
        </p>

        <h3>Does GGTV collect my personal information?</h3>
        <p>
          You don't need an account and we don't use advertising. We keep a record of visits, with approximate
          location but not your IP address, for up to 90 days. If you join the live chat, others can see the
          name and messages you type. See our <Link to="/privacy">Privacy Policy</Link> for details.
        </p>

        <h2>Watch on the web</h2>
        <p>
          You can also watch GGTV in any web browser on <Link to="/">our home page</Link>.
        </p>
      </article>
    </main>
  )
}

export default SupportPage
