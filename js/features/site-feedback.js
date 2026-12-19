(function () {
  'use strict';

  if (window.__matSiteFeedbackV2Installed) return;
  window.__matSiteFeedbackV2Installed = true;

  const $ = (id) => document.getElementById(id);
  const modal = $('site-feedback-modal');
  const form = $('site-feedback-form');
  const likeToggle = $('site-feedback-like');
  const likeCountOne = $('site-feedback-like-count-one');
  const likeCountTwo = $('site-feedback-like-count-two');
  const likeStatus = $('site-feedback-like-status');
  const formStatus = $('site-feedback-status');
  const closeButton = $('site-feedback-close');
  const cancelButton = $('site-feedback-cancel');
  const submitButton = $('site-feedback-submit');
  const ratingOptions = Array.from(document.querySelectorAll('[data-feedback-rating]'));
  const ratingLabels = ['Hate it', 'Not great', "It's ok", 'Love it'];

  if (!modal || !form || !likeToggle || !likeCountOne || !likeCountTwo) return;

  const FIREBASE_APP_NAME = 'mat-site-feedback-likes';
  const VOTES_COLLECTION = 'siteLikeVotes';
  const LEGACY_VISITOR_KEY = 'mat_site_like_visitor_v1';
  let previousFocus = null;
  let feedbackRating = null;
  let legacyLiked = false;
  let legacyCount = null;
  let currentLiked = false;
  let currentCount = null;
  let likesDb = null;
  let authUid = '';
  let likesReady = false;
  let likesBusy = false;
  let likesInitPromise = null;
  let unsubscribeLikes = null;

  function setStatus(element, message, isError) {
    if (!element) return;
    element.textContent = message || '';
    element.classList.toggle('is-error', !!isError);
  }

  function getLegacyVisitorId() {
    let id = '';
    try { id = localStorage.getItem(LEGACY_VISITOR_KEY) || ''; } catch (_) {}
    if (id) return id;

    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      id = window.crypto.randomUUID();
    } else if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(16);
      window.crypto.getRandomValues(bytes);
      id = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    } else {
      throw new Error('This browser cannot create a secure Like identifier.');
    }
    try { localStorage.setItem(LEGACY_VISITOR_KEY, id); } catch (_) {}
    return id;
  }

  async function readLegacyLikeSnapshot() {
    const endpoint = String(window.MED_LEADERBOARD_API_URL || '').trim();
    if (!endpoint) throw new Error('The previous shared Like data source is not configured.');
    const url = new URL(endpoint);
    url.searchParams.set('action', 'siteLikes');
    url.searchParams.set('visitorId', getLegacyVisitorId());

    const response = await fetch(url.toString(), {
      method: 'GET', mode: 'cors', credentials: 'omit', cache: 'no-store'
    });
    if (!response.ok) throw new Error('The previous shared Like data source returned HTTP ' + response.status + '.');

    const data = await response.json();
    if (!data || data.success !== true ||
        !Number.isSafeInteger(Number(data.count)) || Number(data.count) < 0 ||
        typeof data.liked !== 'boolean') {
      throw new Error('The previous shared Like data source returned an invalid count.');
    }
    return { count: Number(data.count), liked: data.liked };
  }

  function renderLikes(count, isLiked) {
    const total = Math.max(0, Number(count) || 0);
    likeToggle.checked = !!isLiked;
    likeCountOne.textContent = Number(total - (isLiked ? 1 : 0)).toLocaleString();
    likeCountTwo.textContent = Number(total + (isLiked ? 0 : 1)).toLocaleString();
    likeToggle.setAttribute(
      'aria-label',
      (isLiked ? 'Remove like' : 'Like this website') + '. ' + total.toLocaleString() + ' total likes.'
    );
    likeToggle.disabled = !likesReady || likesBusy;
  }

  function subscribeToLiveLikes() {
    if (!likesDb || unsubscribeLikes) return;

    unsubscribeLikes = likesDb.collection(VOTES_COLLECTION).onSnapshot(
      function (snapshot) {
        let totalDelta = 0;
        let ownVoteData = null;

        snapshot.docs.forEach(function (documentSnapshot) {
          const vote = documentSnapshot.data() || {};
          totalDelta += (vote.liked === true ? 1 : 0) - (vote.legacyLikedAtCutover === true ? 1 : 0);
          if (documentSnapshot.id === authUid) ownVoteData = vote;
        });

        currentLiked = ownVoteData ? ownVoteData.liked === true : legacyLiked;
        currentCount = Math.max(0, legacyCount + totalDelta);
        likesReady = true;
        renderLikes(currentCount, currentLiked);
        setStatus(likeStatus, '', false);
      },
      function (error) {
        console.error('Live site-like listener failed:', error);
        likesReady = false;
        unsubscribeLikes = null;
        likesInitPromise = null;
        likeToggle.disabled = true;
        setStatus(likeStatus, 'Live Likes need Firebase Anonymous sign-in and the SiteLikes Firestore rule.', true);
      }
    );
  }

  async function initialiseLiveLikes() {
    if (likesReady) {
      subscribeToLiveLikes();
      return;
    }
    if (likesInitPromise) return likesInitPromise;

    likesInitPromise = (async function () {
      setStatus(likeStatus, 'Connecting to live Likes…', false);
      likeToggle.disabled = true;

      // Read the previous count as a fixed migration baseline; legacy rows are never modified.
      if (legacyCount === null) {
        const legacy = await readLegacyLikeSnapshot();
        legacyCount = legacy.count;
        legacyLiked = legacy.liked;
      }

      const firebase = window.firebase;
      const config = window.firebaseConfig;
      if (!firebase || !config || typeof firebase.initializeApp !== 'function') {
        throw new Error('Firebase is not available for live Likes.');
      }

      let likesApp = firebase.apps.find((app) => app.name === FIREBASE_APP_NAME);
      if (!likesApp) likesApp = firebase.initializeApp(config, FIREBASE_APP_NAME);

      const likesAuth = likesApp.auth();
      likesDb = likesApp.firestore();

      // The named app has its own Anonymous Auth session; the main student session is not replaced.
      let user = likesAuth.currentUser;
      if (!user) {
        const credential = await likesAuth.signInAnonymously();
        user = credential && credential.user;
      }
      if (!user || !user.uid) throw new Error('Firebase could not create a Likes-only visitor session.');
      authUid = user.uid;

      const ownVoteRef = likesDb.collection(VOTES_COLLECTION).doc(authUid);
      const ownVote = await ownVoteRef.get();
      if (!ownVote.exists && legacyLiked) {
        const serverTimestamp = firebase.firestore.FieldValue.serverTimestamp();
        await ownVoteRef.set({
          liked: true,
          legacyLikedAtCutover: true,
          createdAt: serverTimestamp,
          updatedAt: serverTimestamp
        });
      }

      subscribeToLiveLikes();
    })().catch(function (error) {
      console.error('Could not initialise live site Likes:', error);
      likesReady = false;
      likeToggle.disabled = true;
      setStatus(
        likeStatus,
        error && error.code === 'auth/operation-not-allowed'
          ? 'Firebase Anonymous sign-in must be enabled for live Likes.'
          : (error.message || 'Could not connect to live Likes.'),
        true
      );
      likesInitPromise = null;
      throw error;
    });

    return likesInitPromise;
  }

  function setLikeBusy(busy) {
    likesBusy = busy;
    likeToggle.disabled = !likesReady || busy;
    likeToggle.setAttribute('aria-busy', String(busy));
  }

  likeToggle.disabled = true;
  likeToggle.addEventListener('change', async function () {
    if (!likesReady || likesBusy || !likesDb || !authUid) {
      likeToggle.checked = currentLiked;
      return;
    }

    const requestedLike = likeToggle.checked;
    setLikeBusy(true);
    setStatus(likeStatus, 'Updating the shared count…', false);

    try {
      const firebase = window.firebase;
      const voteRef = likesDb.collection(VOTES_COLLECTION).doc(authUid);
      const timestamp = firebase.firestore.FieldValue.serverTimestamp();

      await likesDb.runTransaction(async function (transaction) {
        const snapshot = await transaction.get(voteRef);
        if (snapshot.exists) {
          const existing = snapshot.data() || {};
          if ((existing.liked === true) === requestedLike) return;
          transaction.update(voteRef, { liked: requestedLike, updatedAt: timestamp });
        } else {
          if (requestedLike === legacyLiked) return;
          transaction.set(voteRef, {
            liked: requestedLike,
            legacyLikedAtCutover: legacyLiked,
            createdAt: timestamp,
            updatedAt: timestamp
          });
        }
      });

      currentLiked = requestedLike;
      setStatus(likeStatus, requestedLike ? 'Thanks for your Like!' : 'Your Like was removed.', false);
      // The realtime snapshot updates the global count and animated number.
    } catch (error) {
      console.error('Could not update shared Likes:', error);
      likeToggle.checked = currentLiked;
      setStatus(
        likeStatus,
        error && error.code === 'permission-denied'
          ? 'The SiteLikes Firestore rule must be published before voting.'
          : (error.message || 'Could not update the shared Like count.'),
        true
      );
    } finally {
      setLikeBusy(false);
    }
  });

  function selectRating(option, focusOption) {
    feedbackRating = Number(option.dataset.feedbackRating);
    ratingOptions.forEach(function (ratingOption) {
      const selected = ratingOption === option;
      ratingOption.setAttribute('aria-checked', String(selected));
      ratingOption.tabIndex = selected ? 0 : -1;
    });
    if (focusOption) option.focus();
  }

  function resetFeedbackForm() {
    form.reset();
    feedbackRating = null;
    ratingOptions.forEach(function (option, index) {
      option.setAttribute('aria-checked', 'false');
      option.tabIndex = index === 0 ? 0 : -1;
    });
    setStatus(formStatus, '', false);
  }

  ratingOptions.forEach(function (option, index) {
    option.tabIndex = index === 0 ? 0 : -1;
    option.addEventListener('click', function () { selectRating(option, false); });
    option.addEventListener('keydown', function (event) {
      const currentIndex = ratingOptions.indexOf(option);
      let nextIndex = currentIndex;
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') nextIndex = (currentIndex + 1) % ratingOptions.length;
      else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') nextIndex = (currentIndex - 1 + ratingOptions.length) % ratingOptions.length;
      else if (event.key === 'Home') nextIndex = 0;
      else if (event.key === 'End') nextIndex = ratingOptions.length - 1;
      else return;
      event.preventDefault();
      selectRating(ratingOptions[nextIndex], true);
    });
  });

  function openFeedback(event) {
    const trigger = event && event.currentTarget ? event.currentTarget : document.activeElement;
    if (typeof window.closeAppSidebar === 'function') window.closeAppSidebar();
    previousFocus = trigger && trigger.closest && trigger.closest('#app-sidebar')
      ? $('sidebar-toggle') || trigger
      : trigger;

    modal.hidden = false;
    document.body.classList.add('site-feedback-open');
    closeButton.focus();
    initialiseLiveLikes().catch(function () {
      // The modal already shows an actionable connection message.
    });
  }

  function closeFeedback() {
    resetFeedbackForm();
    modal.hidden = true;
    document.body.classList.remove('site-feedback-open');
    if (typeof unsubscribeLikes === 'function') {
      unsubscribeLikes();
      unsubscribeLikes = null;
      // If the first snapshot had not arrived, allow the next open to subscribe again.
      if (!likesReady) likesInitPromise = null;
    }
    if (previousFocus && typeof previousFocus.focus === 'function') previousFocus.focus();
  }

  document.querySelectorAll('[data-open-site-feedback]').forEach(function (button) {
    button.addEventListener('click', openFeedback);
  });
  closeButton.addEventListener('click', closeFeedback);
  cancelButton.addEventListener('click', closeFeedback);
  modal.addEventListener('click', function (event) {
    if (event.target === modal) closeFeedback();
  });
  modal.addEventListener('keydown', function (event) {
    if (event.key !== 'Tab') return;
    const focusable = Array.from(modal.querySelectorAll(
      'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
    )).filter(function (element) {
      return !element.hidden && (!element.matches('[role="radio"]') || element.tabIndex === 0);
    });
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && !modal.hidden) closeFeedback();
  });

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    const endpoint = String(window.MED_CONTACT_ENDPOINT || '').trim();
    if (!endpoint) {
      setStatus(formStatus, 'The feedback message endpoint is not configured.', true);
      return;
    }

    const message = $('site-feedback-message').value.trim();
    if (!message) {
      setStatus(formStatus, 'Write a short message before sending.', true);
      $('site-feedback-message').focus();
      return;
    }

    submitButton.disabled = true;
    setStatus(formStatus, 'Sending your feedback…', false);
    try {
      await fetch(endpoint, {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          name: $('site-feedback-name').value.trim() || 'Website Feedback',
          email: $('site-feedback-email').value.trim(),
          message: '[Website Feedback]' +
            (feedbackRating ? '\nRating: ' + feedbackRating + '/4 — ' + ratingLabels[feedbackRating - 1] : '') +
            '\nPhone: ' + ($('site-feedback-phone').value.trim() || 'Not provided') +
            '\n\n' + message
        })
      });
      resetFeedbackForm();
      setStatus(formStatus, 'Your feedback was sent. Thank you!', false);
    } catch (error) {
      console.error('Could not send feedback:', error);
      setStatus(formStatus, 'Could not send feedback. Please try again or use Get in Touch.', true);
    } finally {
      submitButton.disabled = false;
    }
  });
})();