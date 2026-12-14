(function () {
    'use strict';

    if (window.__matSiteFeedbackInstalled) return;
    window.__matSiteFeedbackInstalled = true;

    const $ = (id) => document.getElementById(id);
    const modal = $('site-feedback-modal');
    const form = $('site-feedback-form');
    const likeToggle = $('site-feedback-like');
    const likeCountOne = $('site-feedback-like-count-one');
    const likeCountTwo = $('site-feedback-like-count-two');
    const likeStatus = $('site-feedback-like-status');
    const formStatus = $('site-feedback-status');
    const closeButton = $('site-feedback-close');
    const feedbackChoices = Array.from(document.querySelectorAll('[data-feedback-type]'));
    if (!modal || !form || !likeToggle || !likeCountOne || !likeCountTwo) return;

    let liked = false;
    let likeBusy = false;
    let loadingLikes = false;
    let refreshTimer = 0;
    let previousFocus = null;
    let visitorId = '';
    let feedbackType = '';

    function setStatus(element, message, isError) {
        if (!element) return;
        element.textContent = message;
        element.classList.toggle('is-error', !!isError);
    }

    function getVisitorId() {
        const key = 'mat_site_like_visitor_v1';
        let id = localStorage.getItem(key);
        if (!id) {
            if (window.crypto && typeof window.crypto.randomUUID === 'function') {
                id = window.crypto.randomUUID();
            } else if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
                const bytes = new Uint8Array(16);
                window.crypto.getRandomValues(bytes);
                id = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
            } else {
                throw new Error('This browser cannot create a secure like identifier.');
            }
            localStorage.setItem(key, id);
        }
        return id;
    }

    async function readJson(response) {
        if (!response.ok) throw new Error('Backend request failed (HTTP ' + response.status + ').');
        const data = await response.json();
        if (!data || data.success !== true) throw new Error(data && data.error || 'Backend request failed.');
        return data;
    }

    function renderLikes(count, isLiked) {
        likeToggle.checked = isLiked;
        likeCountOne.textContent = Number(count - (isLiked ? 1 : 0)).toLocaleString();
        likeCountTwo.textContent = Number(count + (isLiked ? 0 : 1)).toLocaleString();
        likeToggle.setAttribute('aria-label', (isLiked ? 'Remove like' : 'Like this website') + '. ' + Number(count).toLocaleString() + ' total likes.');
    }

    async function loadLikes() {
        if (loadingLikes || likeBusy) return;
        loadingLikes = true;
        likeToggle.disabled = true;
        try {
            const endpoint = String(window.MED_LEADERBOARD_API_URL || '').trim();
            if (!endpoint) throw new Error('Shared like-count API is not configured.');
            visitorId = getVisitorId();
            const url = new URL(endpoint);
            url.searchParams.set('action', 'siteLikes');
            url.searchParams.set('visitorId', visitorId);
            const response = await fetch(url.toString(), {
                method: 'GET',
                mode: 'cors',
                credentials: 'omit',
                cache: 'no-store'
            });
            const data = await readJson(response);
            if (!Number.isSafeInteger(Number(data.count)) || Number(data.count) < 0 || typeof data.liked !== 'boolean') {
                throw new Error('Backend returned an invalid shared like count.');
            }
            liked = data.liked;
            renderLikes(Number(data.count), liked);
            likeToggle.disabled = false;
            setStatus(likeStatus, '', false);
        } finally {
            loadingLikes = false;
        }
    }

    function setLikeBusy(busy) {
        likeBusy = busy;
        likeToggle.disabled = busy;
        likeToggle.setAttribute('aria-busy', String(busy));
    }

    likeToggle.disabled = true;
    likeToggle.addEventListener('change', async function () {
        if (likeBusy || !visitorId) return;
        const requestedLike = likeToggle.checked;
        setLikeBusy(true);
        setStatus(likeStatus, 'Updating the shared count…', false);
        try {
            const endpoint = String(window.MED_LEADERBOARD_API_URL || '').trim();
            if (!endpoint) throw new Error('Shared like-count API is not configured.');
            const response = await fetch(endpoint, {
                method: 'POST',
                mode: 'cors',
                credentials: 'omit',
                cache: 'no-store',
                headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                body: JSON.stringify({ action: 'setSiteLike', visitorId, liked: requestedLike })
            });
            const data = await readJson(response);
            if (!Number.isSafeInteger(Number(data.count)) || Number(data.count) < 0 || typeof data.liked !== 'boolean') {
                throw new Error('Backend returned an invalid shared like count.');
            }
            liked = data.liked;
            renderLikes(Number(data.count), liked);
            setStatus(likeStatus, liked ? 'Thanks for your like!' : 'Your like was removed.', false);
        } catch (error) {
            likeToggle.checked = liked;
            setStatus(likeStatus, error.message || 'Could not update the shared like count.', true);
        } finally {
            setLikeBusy(false);
        }
    });

    feedbackChoices.forEach((choice) => {
        choice.addEventListener('click', function () {
            feedbackType = choice.dataset.feedbackType || '';
            feedbackChoices.forEach((option) => {
                option.setAttribute('aria-pressed', String(option === choice));
            });
        });
    });

    function openFeedback() {
        const trigger = document.activeElement;
        if (typeof window.closeAppSidebar === 'function') window.closeAppSidebar();
        previousFocus = trigger && trigger.closest && trigger.closest('#app-sidebar')
            ? $('sidebar-toggle') || trigger
            : trigger;
        modal.hidden = false;
        document.body.classList.add('site-feedback-open');
        closeButton.focus();
        loadLikes().catch((error) => {
            likeToggle.disabled = true;
            setStatus(likeStatus, error.message || 'Could not load the shared like count.', true);
        });
        window.clearInterval(refreshTimer);
        refreshTimer = window.setInterval(() => {
            if (document.visibilityState === 'visible') {
                loadLikes().catch((error) => setStatus(likeStatus, error.message || 'Could not refresh the shared like count.', true));
            }
        }, 30000);
    }

    function closeFeedback() {
        modal.hidden = true;
        document.body.classList.remove('site-feedback-open');
        window.clearInterval(refreshTimer);
        refreshTimer = 0;
        if (previousFocus && typeof previousFocus.focus === 'function') previousFocus.focus();
    }

    document.querySelectorAll('[data-open-site-feedback]').forEach((button) => {
        button.addEventListener('click', openFeedback);
    });
    closeButton.addEventListener('click', closeFeedback);
    modal.addEventListener('click', (event) => {
        if (event.target === modal) closeFeedback();
    });
    modal.addEventListener('keydown', (event) => {
        if (event.key !== 'Tab') return;
        const focusable = Array.from(modal.querySelectorAll(
            'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
        )).filter((element) => !element.hidden && !element.closest('details:not([open])'));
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
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && !modal.hidden) closeFeedback();
    });

    form.addEventListener('submit', async function (event) {
        event.preventDefault();
        const button = $('site-feedback-submit');
        const endpoint = String(window.MED_CONTACT_ENDPOINT || '').trim();
        if (!endpoint) {
            setStatus(formStatus, 'The existing contact endpoint is not configured.', true);
            return;
        }
        const name = $('site-feedback-name').value.trim();
        const emailInput = $('site-feedback-email');
        const email = emailInput.value.trim();
        const message = $('site-feedback-message').value.trim();
        if (!message) {
            setStatus(formStatus, 'Write a short message before sending.', true);
            $('site-feedback-message').focus();
            return;
        }
        if (email && !emailInput.checkValidity()) {
            emailInput.closest('details').open = true;
            emailInput.reportValidity();
            return;
        }

        button.disabled = true;
        setStatus(formStatus, 'Sending your feedback…', false);
        try {
            await fetch(endpoint, {
                method: 'POST',
                mode: 'no-cors',
                headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                body: JSON.stringify({
                    name,
                    email,
                    message: '[Website Feedback]' + (feedbackType ? '\nType: ' + feedbackType : '') + '\n\n' + message
                })
            });
            form.reset();
            feedbackType = '';
            feedbackChoices.forEach((choice) => choice.setAttribute('aria-pressed', 'false'));
            setStatus(formStatus, 'Your feedback was sent through the existing contact channel.', false);
        } catch (error) {
            setStatus(formStatus, 'Could not send feedback. Please try again or use Get in Touch.', true);
        } finally {
            button.disabled = false;
        }
    });
})();
