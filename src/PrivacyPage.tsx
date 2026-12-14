import { useEffect } from 'react'

const OWNER = 'GG HighTech Pro'
const CONTACT = 'ggtvja@gmail.com'
const UPDATED = 'December 14, 2026'

// The privacy policy the app stores link to. It covers the website and every GGTV app.
function PrivacyPage() {
  useEffect(() => {
    document.title = 'GGTV | Privacy Policy'
    return () => { document.title = 'GGTV | Live Broadcast' }
  }, [])

  return (
    <main className="page-wrap legal-page">
      <div className="eyebrow">GGTV BROADCAST NETWORK <span> / </span> PRIVACY</div>
      <div className="page-heading">
        <div>
          <h1>Privacy Policy</h1>
          <p>Last updated {UPDATED}</p>
        </div>
      </div>

      <article className="legal-body">
        <p>
          GGTV is a live television channel run by {OWNER} ("we", "us"). This policy explains what information
          is handled when you watch GGTV on this website or in the GGTV apps for iPhone, Android, Apple TV,
          Android TV, Fire TV, Roku, Samsung and LG TVs.
        </p>

        <h2>The short version</h2>
        <p>
          You can watch GGTV without an account. We don't ask for your email address, phone number or
          payment details, and we only ask for a name if you join the live chat. We
          don't use advertising, and we don't sell information about you. We do keep a
          record of visits for up to 90 days, including approximate location but not your IP address, so we
          know how many people watch and where.
        </p>

        <h2>Information we handle</h2>
        <ul>
          <li>
            <strong>Connection information.</strong> To play the channel and show the schedule, your device
            connects to our servers. Like any website, the servers receive your IP address, the type of
            device or browser and the time of the request. Our hosting provider also keeps these in
            short-term technical logs, used to keep the service running and secure.
          </li>
          <li>
            <strong>Viewing records.</strong> While you watch, we record the type of device or browser, when
            you started and stopped watching, and the approximate location (country, region and town) your IP
            address suggests. We work out the location on our own servers and don't use your device's GPS. We
            don't save your IP address in these records. We save a scrambled code made from it, which lets us
            count viewers without counting the same one twice. Only GGTV administrators can see these records, and we delete them after 90 days.
          </li>
          <li>
            <strong>Live chat.</strong> If you join the chat on our website, the name you type and your
            messages are shown to everyone in the chat and to GGTV staff, and may be read on air. We use your
            IP address while you are connected to limit spam, and don't save it with your messages. Messages
            are deleted when the next chat opens, and at most a day after the chat closes.
          </li>
          <li>
            <strong>On your device.</strong> The website and apps don't set tracking cookies. If you join the
            chat, your browser remembers your chat name and a random code so you can rejoin as the same person. The website may save a copy of
            its own pages so it can show a message when you're offline.
          </li>
          <li>
            <strong>Studio staff.</strong> Only GGTV staff sign in, to the studio area of the website, and
            that sign-in uses a cookie to keep their session open. Viewers never need to sign in.
          </li>
        </ul>

        <h2>How we use it</h2>
        <p>
          To deliver the channel and its schedule, to understand how many people watch, where and on what
          devices, to fix problems and to protect the service from abuse. We don't use the information for
          advertising or to work out who you are.
        </p>

        <h2>Sharing</h2>
        <p>
          We don't sell, rent or trade information. Our servers are run by hosting providers that process
          connection data on our behalf. We may disclose information if the law requires it.
        </p>

        <h2>App stores and devices</h2>
        <p>
          Apple, Google, Amazon, Roku, Samsung and LG run the stores and devices the apps are installed from,
          and they handle information under their own privacy policies.
        </p>

        <h2>Children</h2>
        <p>
          GGTV is for a general audience. We don't ask anyone, including children under 13, for contact
          details. Children should ask a parent before joining the live chat, and nobody should share private
          details there. You don't need to use your real name, and the viewing records described above don't tell us a viewer's age.
        </p>

        <h2>Changes</h2>
        <p>
          If this policy changes, we'll update it on this page and change the date at the top.
        </p>

        <h2>Contact</h2>
        <p>
          Questions about this policy or your information: <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.
        </p>
      </article>
    </main>
  )
}

export default PrivacyPage
