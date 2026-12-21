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
    const screenshotInput = $('site-feedback-screenshot');
    const screenshotStatus = $('site-feedback-screenshot-status');
    const closeButton = $('site-feedback-close');
    const cancelButton = $('site-feedback-cancel');
    const ratingOptions = Array.from(document.querySelectorAll('[data-feedback-rating]'));
    const ratingLabels = ['Hate it', 'Not great', "It's ok", 'Love it'];
    if (!modal || !form || !likeToggle || !likeCountOne || !likeCountTwo) return;

    let liked = false;
    let likeBusy = false;
    let loadingLikes = false;
    let previousFocus = null;
    let visitorId = '';
    let feedbackRating = null;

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

    async function getLikeCredentials() {
        const activeApp = window.app;
        const authUser = activeApp && activeApp.authUser;
        if (authUser && typeof authUser.getIdToken === 'function') {
            return { idToken: await authUser.getIdToken() };
        }
        let guestToken = '';
        try {
            if (!localStorage.getItem('med_guest_session_expired_v1')) {
                guestToken = String(localStorage.getItem('med_sheet_guest_token_v1') || '').trim();
            }
        } catch (_) {}
        if (guestToken) return { guestToken };
        return { visitorId: getVisitorId() };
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

    let likeLoadSequence = 0;

    async function loadLikes(force) {
        if ((loadingLikes && !force) || likeBusy) return;
        const requestSequence = ++likeLoadSequence;
        loadingLikes = true;
        likeToggle.disabled = true;
        try {
            const endpoint = String(window.MED_SUPABASE_API_URL || window.MED_LEADERBOARD_API_URL || '').trim();
            if (!endpoint) throw new Error('Shared like-count API is not configured.');
            const credentials = await getLikeCredentials();
            visitorId = credentials.visitorId || '';
            const response = await fetch(endpoint, {
                method: 'POST',
                mode: 'cors',
                credentials: 'omit',
                cache: 'no-store',
                headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                body: JSON.stringify(Object.assign({ action: 'siteLikes' }, credentials))
            });
            const data = await readJson(response);
            if (requestSequence !== likeLoadSequence) return;
            if (!Number.isSafeInteger(Number(data.count)) || Number(data.count) < 0 || typeof data.liked !== 'boolean') {
                throw new Error('Backend returned an invalid shared like count.');
            }
            liked = data.liked;
            renderLikes(Number(data.count), liked);
            likeToggle.disabled = false;
            setStatus(likeStatus, '', false);
        } catch (error) {
            if (requestSequence === likeLoadSequence) throw error;
        } finally {
            if (requestSequence === likeLoadSequence) loadingLikes = false;
        }
    }

    function setLikeBusy(busy) {
        likeBusy = busy;
        likeToggle.disabled = busy;
        likeToggle.setAttribute('aria-busy', String(busy));
    }

    likeToggle.disabled = true;
    likeToggle.addEventListener('change', async function () {
        if (likeBusy) return;
        const requestedLike = likeToggle.checked;
        setLikeBusy(true);
        setStatus(likeStatus, 'Updating the shared count…', false);
        try {
            const endpoint = String(window.MED_SUPABASE_API_URL || window.MED_LEADERBOARD_API_URL || '').trim();
            if (!endpoint) throw new Error('Shared like-count API is not configured.');
            const response = await fetch(endpoint, {
                method: 'POST',
                mode: 'cors',
                credentials: 'omit',
                cache: 'no-store',
                headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                body: JSON.stringify(Object.assign({ action: 'setSiteLike', liked: requestedLike }, await getLikeCredentials()))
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

    function selectRating(option, focusOption) {
        feedbackRating = Number(option.dataset.feedbackRating);
        ratingOptions.forEach((ratingOption) => {
            const selected = ratingOption === option;
            ratingOption.setAttribute('aria-checked', String(selected));
            ratingOption.tabIndex = selected ? 0 : -1;
        });
        if (focusOption) option.focus();
    }

    function clearFeedback() {
        form.reset();
        feedbackRating = null;
        ratingOptions.forEach((option, index) => {
            option.setAttribute('aria-checked', 'false');
            option.tabIndex = index === 0 ? 0 : -1;
        });
        setStatus(formStatus, '', false);
        if (screenshotInput) screenshotInput.value = '';
        if (screenshotStatus) screenshotStatus.textContent = 'Attach a screenshot to help us understand the issue.';
    }

    ratingOptions.forEach((option, index) => {
        option.tabIndex = index === 0 ? 0 : -1;
        option.addEventListener('click', () => selectRating(option, false));
        option.addEventListener('keydown', (event) => {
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

    function openFeedback() {
        const trigger = document.activeElement;
        if (typeof window.closeAppSidebar === 'function') window.closeAppSidebar();
        previousFocus = trigger && trigger.closest && trigger.closest('#app-sidebar')
            ? $('sidebar-toggle') || trigger
            : trigger;
        modal.hidden = false;
        document.body.classList.add('site-feedback-open');
        closeButton.focus();
        // Retry the shared Like state whenever the panel opens. If the first
        // page-load request failed, the control must not remain disabled until
        // the visitor refreshes the entire website.
        loadLikes().catch((error) => {
            likeToggle.disabled = true;
            setStatus(likeStatus, error.message || 'Could not load the shared like count.', true);
        });
    }

    function closeFeedback() {
        clearFeedback();
        modal.hidden = true;
        document.body.classList.remove('site-feedback-open');
        if (previousFocus && typeof previousFocus.focus === 'function') previousFocus.focus();
    }

    document.querySelectorAll('[data-open-site-feedback]').forEach((button) => {
        button.addEventListener('click', openFeedback);
    });
    closeButton.addEventListener('click', closeFeedback);
    cancelButton.addEventListener('click', closeFeedback);
    modal.addEventListener('click', (event) => {
        if (event.target === modal) closeFeedback();
    });
    modal.addEventListener('keydown', (event) => {
        if (event.key !== 'Tab') return;
        const focusable = Array.from(modal.querySelectorAll(
            'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
        )).filter((element) => !element.hidden && (!element.matches('[role="radio"]') || element.tabIndex === 0));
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
            setStatus(formStatus, 'The existing contact service is not configured.', true);
            return;
        }
        const message = $('site-feedback-message').value.trim();
        if (!message) {
            setStatus(formStatus, 'Write a short message before sending.', true);
            $('site-feedback-message').focus();
            return;
        }
        button.disabled = true;
        setStatus(formStatus, 'Sending your feedback…', false);
        try {
            const screenshot = screenshotInput && screenshotInput.files && screenshotInput.files[0] || null;
            let screenshotBase64 = '';
            if (screenshot) {
                const allowedTypes = ['image/png', 'image/jpeg', 'image/webp'];
                if (!allowedTypes.includes(screenshot.type)) throw new Error('Choose a PNG, JPG, or WebP screenshot.');
                if (screenshot.size > 3 * 1024 * 1024) throw new Error('Screenshot must be 3 MB or smaller.');
                screenshotBase64 = await new Promise((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
                    reader.onerror = () => reject(new Error('Could not read the selected screenshot.'));
                    reader.readAsDataURL(screenshot);
                });
            }
            const credentials = await getLikeCredentials();
            const payload = Object.assign({
                action: 'submitIssueReport',
                visitorId: credentials.visitorId || getVisitorId(),
                name: $('site-feedback-name').value.trim() || 'Website Feedback',
                email: $('site-feedback-email').value.trim(),
                phone: $('site-feedback-phone').value.trim(),
                rating: feedbackRating || null,
                message,
                screenshotBase64,
                screenshotMimeType: screenshot ? screenshot.type : '',
                screenshotName: screenshot ? screenshot.name : '',
                pageUrl: window.location.href
            }, credentials);
            const response = await fetch(endpoint, {
                method: 'POST',
                mode: 'cors',
                credentials: 'omit',
                cache: 'no-store',
                headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                body: JSON.stringify(payload)
            });
            const responseText = await response.text();
            let data = null;
            try {
                data = responseText ? JSON.parse(responseText) : null;
            } catch (_) {
                const detail = responseText.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 220);
                throw new Error(
                    'Issue service returned an unreadable response (HTTP ' + response.status + ').' +
                    (detail ? ' Details: ' + detail : ' Check that the Apps Script Web App is deployed as a new version.')
                );
            }
            if (!response.ok || !data || data.success !== true) {
                const serviceError = data && (data.error || data.message || data.reason || data.description);
                const responseDetails = data && typeof data === 'object'
                    ? JSON.stringify(data).slice(0, 260)
                    : String(data || '').slice(0, 260);
                throw new Error(
                    serviceError
                        ? String(serviceError).slice(0, 320)
                        : 'Issue service did not confirm delivery (HTTP ' + response.status + ').' +
                          (responseDetails ? ' Response: ' + responseDetails : ' Check the deployed Apps Script version.')
                );
            }
            clearFeedback();
            if (screenshot && data.screenshotAttached !== true) {
                const screenshotError = String(data.screenshotError || '').trim();
                setStatus(
                    formStatus,
                    'Your report was sent, but Telegram could not attach the screenshot.' +
                        (screenshotError ? ' ' + screenshotError : ''),
                    true
                );
            } else {
                setStatus(formStatus, 'Your report was sent to the MAT team. Thank you!', false);
            }
        } catch (error) {
            setStatus(formStatus, error && error.message || 'Could not send feedback. Please try again.', true);
        } finally {
            button.disabled = false;
        }
    });

    // A Visitor, Guest, and Firebase account have independent Like identities.
    // Re-read immediately after every account/session transition so the icon
    // reflects the active identity while the global count remains unchanged.
    function refreshLikesForActiveIdentity() {
        loadLikes(true).catch((error) => {
            likeToggle.disabled = true;
            setStatus(likeStatus, error.message || 'Could not load the shared like count.', true);
        });
    }
    window.addEventListener('student-auth-state-resolved', refreshLikesForActiveIdentity);
    window.addEventListener('student-profile-loaded', refreshLikesForActiveIdentity);

    loadLikes().catch((error) => {
        likeToggle.disabled = true;
        setStatus(likeStatus, error.message || 'Could not load the shared like count.', true);
    });
    window.setInterval(() => {
        if (document.visibilityState === 'visible') {
            loadLikes().catch((error) => setStatus(likeStatus, error.message || 'Could not refresh the shared like count.', true));
        }
    }, 30000);
})();
