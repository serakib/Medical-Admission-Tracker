/* Medical Admission Tester - application engine
 * Questions are loaded from ./data/questions.json at runtime.
 * Firebase configuration/auth remains external and is never hard-coded here.
 */

import { initializeApp } from "firebase/app";
import { 
    getAuth, 
    signInWithEmailAndPassword, 
    signInWithPopup,
    createUserWithEmailAndPassword, 
    signOut, 
    onAuthStateChanged, 
    updateProfile,
    EmailAuthProvider,
    GoogleAuthProvider,
    reauthenticateWithCredential,
    reauthenticateWithPopup,
    sendPasswordResetEmail,
    deleteUser,
    setPersistence,
    browserLocalPersistence
} from "firebase/auth";
import {
    getFirestore,
    doc,
    getDoc,
    deleteDoc
} from "firebase/firestore";
import { calculateAggregateAccuracy } from "./core/progress-metrics.js";

// Firebase Configuration & Initialization (firebaseApp নাম ব্যবহার করা হয়েছে ডুপ্লিকেট এড়াতে)
const firebaseConfig = {
    apiKey: "AIzaSyBWPpAhnn-OZokPwh5qFRU8McEvh7smlsQ",
    authDomain: "medical-admission-pro.firebaseapp.com",
    projectId: "medical-admission-pro",
    storageBucket: "medical-admission-pro.firebasestorage.app",
    messagingSenderId: "371132803062",
    appId: "1:371132803062:web:220cae49436abf5a9009d7"
};

const firebaseApp = initializeApp(firebaseConfig);
const auth = getAuth(firebaseApp);
const db = getFirestore(firebaseApp);

let QUESTION_BANK = [];

const REGISTERED_ACCOUNT_REQUIRED = true;
const PUBLIC_QUESTION_LIMIT = 50;

class MedicalExamApp {
    constructor() {
        this.views = ['home', 'question-bank', 'practice', 'exam-intro', 'previous', 'setup', 'exam', 'result', 'review', 'profile', 'account', 'leaderboard', 'student-profile', 'syllabus', 'medical-hsc-info'];
        this.currentView = 'home';
        this.currentTheme = localStorage.getItem('med_theme') || 'dark';
        this.language = 'en';
        this.previousSelectedYear = null;
        this.previousShowAnswers = false;
        this.preparedExam = null;
        this.bankMode = 'view';
        this.bankSubject = 'all';
        this.bankCategory = null;
        this.previousCategory = null;
        this.bankYear = '2026-2027';
        this.bankSearch = '';
        this.bankPageSize = 25;
        this.bankVisibleCount = 25;
        this.bankRenderedCount = 0;
        this.__bankFilterSignature = null;
        this.practiceIndex = 0;
        this.practiceSession = null;
        this.practiceTimerInterval = null;
        this.leaderboardCacheKey = 'med_sheet_leaderboard_cache_v1';
        this.leaderboardLocalKey = 'med_sheet_leaderboard_cache_v1';
        this.leaderboardSyncKey = 'med_sheet_exam_pending_v1';
        this.firestore = db;
        this.profile = null;
        
        // Exam Setup Options
        this.setup = {
            mode: 'model', // 'random', 'model', 'previous'
            subject: 'all',
            questionsCount: 30,
            durationMins: 30,
            examCategory: 'both'
        };

        // Active Exam State
        this.examState = {
            questions: [],
            userAnswers: [], // Array of selected option indices (or null)
            markedForReview: [], // Array of booleans
            currentIndex: 0,
            timerSeconds: 0,
            timerInterval: null,
            timeUsedSeconds: 0,
            submitted: false
        };

        this.questionBank = [];
        this.questionsLoaded = false;
        this.authUser = null;
        this.auth = auth;
        this.authMode = 'login';
        this.authReady = false;
        this.authStateResolved = false;
        this.__medicalRegistrationInProgress = false;
        this.examActive = false;
        this.beforeUnloadHandler = (event) => { if (this.examActive && !this.examState.submitted) { event.preventDefault(); event.returnValue = ''; } };
        window.addEventListener('beforeunload', this.beforeUnloadHandler);
        window.addEventListener('popstate', event => {
            if (this.examActive && !this.examState.submitted) {
                history.pushState({ exam: true }, '', window.location.href);
                this.confirmSubmitExam('navigation');
                return;
            }
            const state = event.state && typeof event.state === 'object' ? event.state : {};
            let currentPath = window.location.pathname || '/';
            while (currentPath.length > 1 && currentPath.endsWith('/')) currentPath = currentPath.slice(0, -1);
            const sectionRoutes = {
                '/exams': { action: 'menu', menu: 'exams' },
                '/exams/model-tests': { action: 'model-test' },
                '/exams/previous-year-questions': { action: 'previous' },
                '/community': { action: 'menu', menu: 'community' },
                '/community/discussions': { action: 'coming-soon', feature: 'Discussions' },
                '/community/refer-earn': { action: 'coming-soon', feature: 'Refer & Earn' },
                '/community/leaderboard': { action: 'leaderboard' },
                '/community/notifications': { action: 'notifications' },
                '/more': { action: 'menu', menu: 'more' },
                '/more/exchange': { action: 'view', view: 'exchange' },
                '/more/rewards': { action: 'coming-soon', feature: 'Rewards' },
                '/more/redemption-center': { action: 'view', view: 'redemption-center' },
                '/more/feedback': { action: 'feedback' },
                '/more/contact': { action: 'contact' },
                '/more/admin-management': { action: 'admin-management' }
            };
            const previousRouteMatch = currentPath.match(/^\/exams\/previous-year-questions\/(medical|dhaka-university)(?:\/(\d{4}-\d{4}))?$/);
            if (previousRouteMatch) {
                const previousCategory = previousRouteMatch[1] === 'medical' ? 'medical' : 'du-ka';
                this.showPreviousYears();
                this.__initialQuestionBankPromise?.then(() => {
                    this.previousCategory = previousCategory;
                    this.renderPreviousYearList();
                    if (previousRouteMatch[2]) this.selectPreviousYear(previousRouteMatch[2], false);
                }).catch(error => console.error('Previous-year history restore failed:', error));
                return;
            }
            if (sectionRoutes[currentPath]) {
                const route = sectionRoutes[currentPath];
                if (route.action === 'menu') this.showView('home');
                else this.activateAppRoute(route);
                return;
            }
            const snapshot = state.matAppSnapshot;
            const category = state.matPreparationRoute && ['medical', 'du-ka'].includes(state.category)
                ? state.category
                : snapshot && ['medical', 'du-ka'].includes(snapshot.bankCategory) ? snapshot.bankCategory : null;
            const routeView = state.matPreparationRoute ? state.view : snapshot?.view;
            if (routeView === 'question-bank' || (!state.matPreparationRoute && snapshot?.view === 'question-bank')) {
                this.openQuestionBank('history');
                const restore = () => {
                    if (!this.questionsLoaded) return;
                    if (category) {
                        this.bankCategory = category;
                        this.bankSubject = snapshot?.bankSubject || 'all';
                        this.bankYear = snapshot?.bankYear || 'all';
                        this.updateQuestionBankFilters();
                        document.getElementById('question-bank-category-picker')?.classList.add('hidden');
                        document.getElementById('question-bank-content')?.classList.remove('hidden');
                        this.renderQuestionBank();
                    } else {
                        this.renderQuestionBankCategoryPicker();
                    }
                };
                if (this.questionsLoaded) restore();
                else this.__initialQuestionBankPromise?.then(restore).catch(error => console.error('Question Bank history restore failed:', error));
                return;
            }
            if (routeView === 'home' && state.matPreparationRoute) {
                this.showView('home');
                return;
            }
            if (routeView === 'practice') {
                this.openPracticeBrowser('history');
                return;
            }
            if (routeView === 'syllabus') {
                this.showView('syllabus');
                return;
            }
            if (routeView === 'medical-hsc-info') {
                this.showView('medical-hsc-info');
                return;
            }
            if (snapshot?.view) this.showView(snapshot.view);
            else this.showView('home');
        });

        this.init();
    }

    async init() {
        this.applyTheme();
        this.initButtonFeedback();
        this.applyLanguage();
        history.replaceState({ ...(history.state && typeof history.state === 'object' ? history.state : {}), app: true }, '', window.location.href);
        this.showView('home');
        this.setDataStatus('loading');

        this.initAuth();

        // Start the initial data refresh immediately and keep it independent from navigation.
        // The same in-flight question request is reused if the user opens Q.Bank meanwhile.
        let loadError = null;
        this.__initialQuestionBankPromise = this.loadQuestionBank({ forceNetwork: true });
        this.__initialQuestionBankPromise = this.__initialQuestionBankPromise.catch(error => {
            loadError = error;
            console.error('Question bank loading failed:', error);
            throw error;
        });

        // Deep links from the public Preparation pages open the existing MAT views.
        // Only the two categories already present in Question Bank are accepted.
        const preparationParams = new URLSearchParams(window.location.search);
        const preparationPath = (window.location.pathname.endsWith('/') ? window.location.pathname.slice(0, -1) : window.location.pathname) || '/';
        const preparationPathRoutes = {
            '/preparation': { view: 'home' },
            '/preparation/question-bank': { view: 'question-bank' },
            '/preparation/practice': { view: 'practice' },
            '/preparation/syllabus': { view: 'syllabus' },
            '/preparation/medical-information': { view: 'medical-hsc-info' },
            '/preparation/admission/medical': { view: 'question-bank', category: 'medical' },
            '/preparation/admission/dhaka-university/a-unit': { view: 'question-bank', category: 'du-ka' },
            '/exams': { action: 'menu', menu: 'exams' },
            '/exams/model-tests': { action: 'model-test' },
            '/exams/previous-year-questions': { action: 'previous' },
            '/community': { action: 'menu', menu: 'community' },
            '/community/discussions': { action: 'coming-soon', feature: 'Discussions' },
            '/community/refer-earn': { action: 'coming-soon', feature: 'Refer & Earn' },
            '/community/leaderboard': { action: 'leaderboard' },
            '/community/notifications': { action: 'notifications' },
            '/more': { action: 'menu', menu: 'more' },
            '/more/exchange': { action: 'view', view: 'exchange' },
            '/more/rewards': { action: 'coming-soon', feature: 'Rewards' },
            '/more/redemption-center': { action: 'view', view: 'redemption-center' },
            '/more/feedback': { action: 'feedback' },
            '/more/contact': { action: 'contact' },
            '/more/admin-management': { action: 'admin-management' }
        };
        const previousYearPathMatch = preparationPath.match(/^\/exams\/previous-year-questions\/(medical|dhaka-university)(?:\/(\d{4}-\d{4}))?$/);
        const previousYearPathRoute = previousYearPathMatch ? {
            action: 'previous',
            category: previousYearPathMatch[1] === 'medical' ? 'medical' : 'du-ka',
            year: previousYearPathMatch[2] || null
        } : null;
        const preparationPathRoute = preparationPathRoutes[preparationPath] || previousYearPathRoute;
        const studyView = preparationParams.get('mat-view') || preparationPathRoute?.view;
        const studyCategory = preparationParams.get('mat-category') || preparationPathRoute?.category;
        const studyYear = preparationParams.get('mat-year');
        const validStudyCategory = ['medical', 'du-ka'].includes(studyCategory);
        if (studyView === 'question-bank') {
            this.openQuestionBank(preparationPathRoute ? 'history' : 'view');
            if (validStudyCategory) {
                this.__initialQuestionBankPromise.then(() => {
                    if (!this.questionsLoaded) return;
                    this.bankCategory = studyCategory;
                    this.bankSubject = 'all';
                    this.bankYear = 'all';
                    this.updateQuestionBankFilters();
                    document.getElementById('question-bank-category-picker')?.classList.add('hidden');
                    document.getElementById('question-bank-content')?.classList.remove('hidden');
                    this.renderQuestionBank();
                }).catch(() => {});
            }
        } else if (studyView === 'previous') {
            this.showPreviousYears();
            if (validStudyCategory) {
                this.__initialQuestionBankPromise.then(() => {
                    if (!this.questionsLoaded) return;
                    this.previousCategory = studyCategory;
                    this.renderPreviousYearList();
                    if (studyYear && this.questionBank.some(q => q.year === studyYear && q.isPreviousYear && this.getQuestionCategory(q) === studyCategory)) {
                        this.selectPreviousYear(studyYear);
                    }
                }).catch(() => {});
            }
        } else if (studyView === 'practice') {
            this.openPracticeBrowser();
        } else if (studyView === 'model-test') {
            this.setupExamQuick('model');
        } else if (studyView === 'syllabus') {
            this.showView('syllabus');
        } else if (studyView === 'medical-info' || studyView === 'medical-hsc-info') {
            this.showView('medical-hsc-info');
        } else if (studyView === 'personal-study') {
            this.showView('home');
            const focusStudyPanel = () => {
                const panel = document.getElementById('mat-study-command');
                if (panel) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
            };
            if (document.getElementById('mat-study-command')) focusStudyPanel();
            else window.addEventListener('mat-study-command-ready', focusStudyPanel, { once: true });
        } else if (studyView === 'home') {
            this.showView('home');
        } else if (preparationPathRoute?.action) {
            this.activateAppRoute(preparationPathRoute);
        }

        this.__initialQuestionBankPromise.then(
            () => window.dispatchEvent(new CustomEvent('medical-initial-data-ready', { detail: { success: true } })),
            error => window.dispatchEvent(new CustomEvent('medical-initial-data-ready', { detail: { success: false, message: error?.message || 'Question Bank could not be loaded' } }))
        );

        // Keep the site interactive while the question bank and account data refresh.
        // Existing per-action loading feedback and the Question Bank status banner remain intact.
        let uiError = null;
        const safeRun = (label, callback) => {
            try {
                const result = callback();
                if (result && typeof result.catch === 'function') {
                    result.catch(error => console.error(`Background ${label} refresh failed:`, error));
                }
            } catch (error) {
                console.error(`Background initialization: ${label} failed:`, error);
                if (!uiError) uiError = error;
            }
        };

        // Performance data is loaded by its own readiness stage, not by an early background request.
        this.__initialLeaderboardPromise = new Promise((resolve, reject) => {
            if (window.MedGlobalLeague && typeof window.MedGlobalLeague.loadLeaderboard === 'function') {
                resolve();
                return;
            }
            const timeout = window.setTimeout(() => reject(new Error('Leaderboard integration did not initialize')), 15000);
            window.addEventListener('medical-leaderboard-adapter-ready', () => {
                window.clearTimeout(timeout);
                resolve();
            }, { once: true });
        })
            .then(() => this.isRegisteredAccount() ? this.loadLeaderboard(true) : { __notApplicable: true, message: 'Login required for leaderboard' })
            .catch(error => {
                console.warn('Initial leaderboard load failed:', error);
                return { __initialLoadFailed: true };
            })
            .finally(() => {
                window.dispatchEvent(new CustomEvent('medical-initial-leaderboard-ready'));
            });
        safeRun('exam setup', () => this.updateSetupUI());
        safeRun('practice browser', () => this.renderPracticeBrowser());

        this.__initialQuestionBankPromise.then(() => {
            safeRun('subject counts', () => this.updateSubjectCountsUI());
            safeRun('exam setup after question refresh', () => this.updateSetupUI());
            safeRun('practice browser after question refresh', () => this.renderPracticeBrowser());
            if (uiError) {
                this.setDataStatus('error', 'প্রশ্নগুলো লোড হয়েছে, কিন্তু পেজের কিছু অংশ দেখাতে সমস্যা হয়েছে। Console error পরীক্ষা করুন।');
            } else {
                this.setDataStatus('ready');
            }
        }).catch(() => {
            // Failure is reported in the existing Question Bank status area;
            // the rest of the website remains usable.
            safeRun('subject counts after question error', () => this.updateSubjectCountsUI());
            safeRun('exam setup after question error', () => this.updateSetupUI());
            safeRun('practice browser after question error', () => this.renderPracticeBrowser());
            this.setDataStatus('error', loadError?.message || 'questions.json could not be loaded.');
        });

        // Initial entry waits for each essential section's real readiness result.
        // A rejected request is reported as Failed; cached data is never promoted to fresh.
        const sectionNamesForLoader = {
            dashboard: 'Dashboard data', leaderboard: 'Leaderboard data', notifications: 'Notifications',
            redemption: 'Redemption Center data', exchange: 'Exchange profile data', profile: 'Profile data',
            'model-test': 'Model Test setup', practice: 'Practice setup', 'question-bank': 'Question Bank', other: 'Other Features'
        };
        const emitSection = (section, status, message = '') => window.dispatchEvent(new CustomEvent('medical-section-status', {
            detail: { section, status, message }
        }));
        const withTimeout = (promise, label, timeoutMs = 16000) => {
            let timeoutId = 0;
            return Promise.race([
                Promise.resolve(promise),
                new Promise((_, reject) => {
                    timeoutId = window.setTimeout(() => reject(new Error(label + ' timed out after ' + Math.round(timeoutMs / 1000) + ' seconds')), timeoutMs);
                })
            ]).finally(() => window.clearTimeout(timeoutId));
        };
        const authReadyPromise = this.authStateResolved
            ? Promise.resolve()
            : withTimeout(new Promise(resolve => window.addEventListener('student-auth-state-resolved', resolve, { once: true })), 'Authentication state', 18000);
        const runSection = async (section, work, timeoutMs = 16000) => {
            emitSection(section, 'loading');
            try {
                const value = await withTimeout(work(), sectionNamesForLoader[section] || section, timeoutMs);
                emitSection(section, value?.__notApplicable ? 'na' : 'ready', value?.message || '');
                return value;
            } catch (error) {
                console.warn('[Initial readiness] ' + section + ' failed:', error);
                emitSection(section, 'failed', error?.message || 'Data could not be verified');
                return { __initialLoadFailed: true, error };
            }
        };
        const dashboardPromise = runSection('dashboard', async () => {
            await authReadyPromise;
            if (!this.authStateResolved) throw new Error('Account identity was not resolved before loading progress.');
            if (this.getLocalIdentityKey() !== 'guest-pending' && !window.MedGlobalLeague) {
                await withTimeout(new Promise(resolve => {
                    if (window.MedGlobalLeague) return resolve(true);
                    window.addEventListener('medical-leaderboard-adapter-ready', () => resolve(true), { once: true });
                }), 'Account progress service');
            }
            return this.loadProgressStats({ awaitServer: this.getLocalIdentityKey() !== 'guest-pending' });
        }, 15000);
        const questionPromise = runSection('question-bank', () => this.__initialQuestionBankPromise, 25000);
        const leaderboardPromise = runSection('leaderboard', async () => {
            await authReadyPromise;
            if (!this.isRegisteredAccount()) return { __notApplicable: true, message: 'Login required for leaderboard' };
            const result = await this.__initialLeaderboardPromise;
            if (result === false || result == null || result?.__initialLoadFailed) {
                throw new Error('Live leaderboard data could not be verified');
            }
            return result;
        }, 15000);
        const profilePromise = runSection('profile', async () => {
            await authReadyPromise;
            if (!this.authStateResolved) throw new Error('Authentication/profile state was not resolved');
            if (this.__initialProfileLoadError) throw new Error(this.__initialProfileLoadError.message || 'Profile data could not be loaded');
            return this.profile || this.authUser || { accountType: 'VISITOR', visitor: true };
        }, 18000);
        const notificationsPromise = runSection('notifications', async () => {
            await authReadyPromise;
            if (!this.isRegisteredAccount()) return { __notApplicable: true, message: 'Login required for notifications' };
            const notifications = window.MedActivityNotifications;
            if (!notifications || typeof notifications.refresh !== 'function') throw new Error('Notifications service did not initialize');
            return notifications.refresh();
        }, 18000);
        const redemptionPromise = runSection('redemption', async () => {
            await authReadyPromise;
            if (!this.isRegisteredAccount()) return { __notApplicable: true, message: 'Login required for Redemption Center' };
            const initialPromoReady = window.MedPromoInitialReady || new Promise(resolve => {
                window.addEventListener('mat-promo-initial-ready', event => resolve(event.detail || { success: false }), { once: true });
            });
            const result = await initialPromoReady;
            if (result?.success === false) throw new Error(result.error || 'Redemption Center data could not be verified');
            return result;
        }, 15000);
        const studyPromise = questionPromise.then(result => {
            if (result?.__initialLoadFailed) throw result.error || new Error('Question Bank unavailable');
            this.updateSetupUI();
            this.renderPracticeBrowser();
            this.updateSubjectCountsUI();
            return true;
        });
        const modelTestPromise = runSection('model-test', async () => {
            await authReadyPromise;
            return this.isRegisteredAccount() ? studyPromise : { __notApplicable: true, message: 'Exams require login' };
        }, 20000);
        const practicePromise = runSection('practice', () => studyPromise, 20000);
        const exchangePromise = runSection('exchange', async () => {
            await authReadyPromise;
            if (!this.isRegisteredAccount()) return { __notApplicable: true, message: 'Login required for Exchange' };
            const dependencies = await Promise.all([profilePromise, dashboardPromise]);
            if (dependencies.some(result => result?.__initialLoadFailed)) throw new Error('Account data could not be verified for Exchange');
            if (this.getLocalIdentityKey() === 'guest-pending') return { __notApplicable: true, message: 'Sign in to load account-specific exchange balance' };
            return this.getAccountProgress();
        }, 15000);
        const otherPromise = runSection('other', async () => {
            await authReadyPromise;
            if (!this.isRegisteredAccount()) return { __notApplicable: true, message: 'Protected features require login' };
            const dependencies = await Promise.all([
                dashboardPromise, profilePromise, leaderboardPromise, notificationsPromise,
                redemptionPromise, exchangePromise, modelTestPromise, practicePromise
            ]);
            if (dependencies.some(result => result?.__initialLoadFailed)) throw new Error('One or more required feature services could not be verified');
            if (!document.getElementById('mat-desktop-header') || !document.getElementById('app-sidebar')) {
                throw new Error('Core navigation shell is incomplete');
            }
            const requiredServices = ['MedGlobalLeague', 'MedStudentFriends', 'MedStudentProfile', 'MedActivityNotifications'];
            let servicesReady = false;
            let stopServiceCheck = false;
            let serviceCheckTimer = 0;
            const servicesPromise = new Promise(resolve => {
                const checkServices = () => {
                    if (stopServiceCheck) return;
                    if (requiredServices.every(name => Boolean(window[name]))) {
                        servicesReady = true;
                        resolve(true);
                        return;
                    }
                    serviceCheckTimer = window.setTimeout(checkServices, 50);
                };
                checkServices();
            }, 52000);
            try {
                await withTimeout(servicesPromise, 'Other Features', 20000);
            } finally {
                stopServiceCheck = true;
                window.clearTimeout(serviceCheckTimer);
            }
            if (!servicesReady) {
                const missingServices = requiredServices.filter(name => !window[name]);
                throw new Error('Feature services not initialized: ' + missingServices.join(', '));
            }
            return true;
        }, 20000);
        // Verify the attempt-history snapshot after the account/performance sync.
        const examHistoryPromise = (async () => {
            const performanceResult = await dashboardPromise;
            if (performanceResult?.__initialLoadFailed) throw performanceResult.error || new Error('Performance data could not be verified');
            const localHistory = JSON.parse(localStorage.getItem(this.getHistoryKey()) || '[]');
            if (!Array.isArray(localHistory)) throw new Error('Exam history data is not a valid list');
            const hasCurrentServerHistory = this.__serverProgressOwner === this.getLocalIdentityKey() &&
                Array.isArray(this.serverExamHistory);
            return { count: hasCurrentServerHistory ? this.serverExamHistory.length : localHistory.length };
        })().catch(error => ({ __initialLoadFailed: true, error }));

        // Requests remain concurrent, while the visible progress follows the
        // seven requested stages and their fixed percentage ranges.
        const initialLoadingStages = [
            { stage: 'leaderboard', promises: [leaderboardPromise] },
            { stage: 'questions', promises: [questionPromise] },
            { stage: 'records', promises: [profilePromise, notificationsPromise] },
            { stage: 'performance', promises: [dashboardPromise] },
            { stage: 'history', promises: [examHistoryPromise] },
            { stage: 'rewards', promises: [redemptionPromise, exchangePromise] },
            { stage: 'remaining', promises: [modelTestPromise, practicePromise, otherPromise] }
        ];
        for (const stage of initialLoadingStages) {
            const stageStartedAt = Date.now();
            window.dispatchEvent(new CustomEvent('medical-initial-loading-stage', {
                detail: { stage: stage.stage, status: 'loading' }
            }));
            const settled = await Promise.allSettled(stage.promises);
            const failed = settled.some(result =>
                result.status === 'rejected' || result.value?.__initialLoadFailed === true
            );
            window.dispatchEvent(new CustomEvent('medical-initial-loading-stage', {
                detail: { stage: stage.stage, status: failed ? 'failed' : 'ready' }
            }));
            // Keep each real stage visible briefly; slow requests retain their full natural wait.
            const minimumStageDisplayMs = failed ? 900 : 550;
            const stageElapsedMs = Date.now() - stageStartedAt;
            if (stageElapsedMs < minimumStageDisplayMs) {
                await new Promise(resolve => window.setTimeout(resolve, minimumStageDisplayMs - stageElapsedMs));
            }
        }

        const sectionResults = await Promise.all([
            dashboardPromise, questionPromise, leaderboardPromise, notificationsPromise,
            redemptionPromise, exchangePromise, profilePromise, modelTestPromise,
            practicePromise, otherPromise
        ]);
        const sectionSuccess = sectionResults.every(result => !result?.__initialLoadFailed);
        window.dispatchEvent(new CustomEvent('medical-sections-ready', { detail: { success: sectionSuccess } }));
        window.dispatchEvent(new CustomEvent('medical-initial-loading-complete', { detail: { success: sectionSuccess } }));
        this.__initialLoadingComplete = true;
        window.dispatchEvent(new CustomEvent('medical-app-ready', { detail: { success: sectionSuccess } }));

        this.__initialQuestionBankPromise.then(
            () => this.startBackgroundQuestionRefresh(),
            () => this.startBackgroundQuestionRefresh()
        );
    }

    setDataStatus(state, message = '') {
        const el = document.getElementById('question-data-status');
        if (!el) return;
        el.className = 'max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2 text-xs';
        if (this.__dataStatusHideTimer) {
            clearTimeout(this.__dataStatusHideTimer);
            this.__dataStatusHideTimer = null;
        }
        el.className = 'question-data-status-banner';
        const refreshButton = '<button type="button" class="question-data-refresh-btn" onclick="window.app.refreshQuestionBank()" aria-label="Refresh the latest questions, answers, and explanations"><i class="fa-solid fa-rotate"></i><span>Refresh Questions</span></button>';
        if (state === 'ready') {
            el.classList.add('is-success');
            el.innerHTML = '<span class="question-data-status-icon"><i class="fa-solid fa-circle-check"></i></span><span><strong>Questions loaded successfully!</strong><small>Questions, answers, and explanations are up to date.</small></span><span class="question-data-status-check"><i class="fa-solid fa-check"></i></span>';
            el.classList.remove('hidden');
            this.__dataStatusHideTimer = setTimeout(() => {
                el.classList.add('is-leaving');
                setTimeout(() => { el.classList.add('hidden'); el.classList.remove('is-leaving'); }, 260);
            }, 1800);
            return;
        }
        el.classList.remove('hidden', 'is-leaving');
        if (state === 'loading') {
            el.classList.add('is-loading');
            el.innerHTML = '<span class="question-data-status-icon"><i class="fa-solid fa-arrows-rotate question-loading-spin"></i></span><span><strong>Loading questions...</strong><small>Fetching the latest questions, answers, and explanations...</small></span><span class="question-loading-dots"><i></i><i></i><i></i></span>';
        } else {
            el.classList.add('is-error');
            el.innerHTML = `<span class="question-data-status-icon"><i class="fa-solid fa-triangle-exclamation"></i></span><span><strong>Could not load questions</strong><small>${this.escapeHtml(message || 'Question Bank could not be loaded।')}</small></span>${refreshButton}`;
        }
    }

    showDataError(message) {
        this.setDataStatus('error', message);
    }

    async refreshQuestionBank() {
        if (this.__questionRefreshInProgress) return;
        this.__questionRefreshInProgress = true;
        const button = document.querySelector('.question-data-refresh-btn');
        if (button) {
            button.disabled = true;
            button.classList.add('is-refreshing');
            button.innerHTML = '<i class="fa-solid fa-rotate question-loading-spin"></i><span>Loading...</span>';
        }
        this.setDataStatus('loading');
        try {
            await this.loadQuestionBank({ forceNetwork: true });
            this.updateSubjectCountsUI();
            this.updateSetupUI();
            this.renderPracticeBrowser();
            if (typeof this.renderQuestionBank === 'function') this.renderQuestionBank();
            this.setDataStatus('ready');
        } catch (error) {
            console.error('Question bank refresh failed:', error);
            this.setDataStatus('error', error.message || 'সর্বশেষ Could not load questions।');
        } finally {
            this.__questionRefreshInProgress = false;
            const currentButton = document.querySelector('.question-data-refresh-btn');
            if (currentButton) {
                currentButton.disabled = false;
                currentButton.classList.remove('is-refreshing');
                currentButton.innerHTML = '<i class="fa-solid fa-rotate"></i><span>Refresh Questions</span>';
            }
        }
    }

    startBackgroundQuestionRefresh() {
        if (this.__backgroundQuestionRefreshStarted) return;
        this.__backgroundQuestionRefreshStarted = true;
        this.__lastBackgroundQuestionRefresh = Date.now();
        const refreshInterval = 5 * 60 * 1000;

        const refreshWhenDue = () => {
            // Keep the shared question dataset fresh across normal browsing views.
            // Never swap data during an exam or an active practice session.
            if (document.hidden || navigator.onLine === false || this.examActive ||
                this.currentView === 'exam' || this.currentView === 'practice' ||
                this.__questionRefreshInProgress) return;
            if (Date.now() - this.__lastBackgroundQuestionRefresh < refreshInterval) return;
            this.refreshQuestionBankInBackground();
        };

        // Check periodically, but only make a request when the page is visible and due.
        this.__backgroundQuestionRefreshTimer = window.setInterval(refreshWhenDue, 60 * 1000);
        document.addEventListener('visibilitychange', refreshWhenDue);
        window.addEventListener('online', refreshWhenDue);
    }

    async refreshQuestionBankInBackground() {
        if (this.__questionRefreshInProgress || this.examActive || this.currentView === 'exam' ||
            this.currentView === 'practice' || navigator.onLine === false || document.hidden) return;
        this.__questionRefreshInProgress = true;
        this.__lastBackgroundQuestionRefresh = Date.now();
        try {
            // Update the in-memory bank quietly. Do not show a loader, replace the
            // current view, or redraw a list the user may currently be interacting with.
            await this.loadQuestionBank({ forceNetwork: true });
        } catch (error) {
            console.warn('Silent question-bank refresh failed; keeping the current data:', error);
        } finally {
            this.__questionRefreshInProgress = false;
        }
    }

    async loadQuestionBank({ forceNetwork = false } = {}) {
        const controller = new AbortController();
        // Keep the timeout active through both response bodies, not only fetch headers.
        const timeoutId = setTimeout(() => controller.abort(), 20000);

        const fetchDataset = async (path, required) => {
            const requestHeaders = { 'Accept': 'application/json' };
            if (forceNetwork) requestHeaders['X-MAT-Background-Refresh'] = '1';
            const response = await fetch(path, {
                cache: forceNetwork ? 'no-store' : 'default',
                headers: requestHeaders,
                signal: controller.signal
            });
            if (!response.ok) {
                if (!required && response.status === 404) return [];
                throw new Error(`${path} (${response.status})`);
            }
            const raw = await response.json();
            if (!Array.isArray(raw)) throw new Error(`${path} must contain a JSON array.`);
            return raw;
        };

        try {
            const [medicalRaw, duKaRaw] = await Promise.all([
                fetchDataset('./data/questions.json', true),
                fetchDataset('./data/du-ka-questions.json', false)
            ]);
            const medical = medicalRaw.map((q, index) => this.normalizeQuestion(q, index))
                .filter(Boolean)
                .map(q => ({ ...q, category: 'medical' }));
            const duKa = duKaRaw.map((q, index) => this.normalizeQuestion(q, medical.length + index))
                .filter(Boolean)
                .map(q => ({ ...q, category: 'du-ka' }));

            if (!medical.length) throw new Error('No valid Medical questions were found in questions.json.');

            this.medicalQuestionBank = medical;
            this.duKaQuestionBank = duKa;
            this.questionBank = [...medical, ...duKa];
            this.publicQuestionSet = null;
            this.getAccessibleQuestionBank();
            this.questionsLoaded = true;
            this.populateYearFilter();
            this.populateQuestionBankYearFilter();
        } catch (error) {
            if (controller.signal.aborted) {
                throw new Error('Question Bank is taking longer than 20 seconds to load. Check your connection and both question data responses.');
            }
            throw error;
        } finally {
            clearTimeout(timeoutId);
        }
    }

    normalizeQuestion(q, index) {
        if (!q || typeof q !== 'object') return null;

        const rawOptions = Array.isArray(q.options)
            ? q.options
            : ['A', 'B', 'C', 'D'].map(k => q.options && q.options[k]);

        const options = rawOptions.map(v => String(v ?? '').trim());
        if (options.length !== 4 || options.some(v => !v)) {
            return null;
        }

        const rawAnswer = q.correctAnswer ?? q.answer;
        let answer = -1;

        if (Number.isInteger(rawAnswer)) {
            answer = rawAnswer;
        } else {
            const value = String(rawAnswer ?? '').trim();
            if (/^[ABCD]$/i.test(value)) {
                answer = 'ABCD'.indexOf(value.toUpperCase());
            } else if (/^[0-3]$/.test(value)) {
                answer = Number(value);
            } else {
                const found = options.findIndex(opt => opt === value);
                if (found >= 0) answer = found;
            }
        }

        if (answer < 0 || answer > 3) return null;

        const questionText = String(q.question ?? q.questionText ?? '').trim();
        if (!questionText) return null;

        const source = String(q.source || 'Model Test').trim();
        const year = q.year === null || q.year === undefined || q.year === '' ? null : String(q.year).trim();

        const rawSubject = String(q.subject || 'general').trim().toLowerCase();
        const subjectAliases = {
            'bio': 'biology',
            'biology - zoology': 'biology',
            'biology - botany': 'biology',
            'chem': 'chemistry',
            'chemistry 1st paper': 'chemistry',
            'chemistry 2nd paper': 'chemistry',
            'phy': 'physics',
            'physics 1st paper': 'physics',
            'physics 2nd paper': 'physics',
            'eng': 'english',
            'general knowledge': 'gk',
            'general knowledge / current affairs': 'gk'
        };
        const subject = subjectAliases[rawSubject] || rawSubject;

        return {
            id: String(q.id || q.questionId || `question_${index + 1}`),
            subject,
            difficulty: String(q.difficulty || 'medium').toLowerCase().trim(),
            source,
            category: String(q.category || q.examCategory || q.admissionCategory || '').trim() || null,
            year,
            question: questionText,
            question_bn: String(q.question_bn || '').trim() || null,
            question_en: String(q.question_en || '').trim() || null,
            options,
            options_bn: Array.isArray(q.options_bn) ? q.options_bn.map(v=>String(v??'').trim()) : null,
            options_en: Array.isArray(q.options_en) ? q.options_en.map(v=>String(v??'').trim()) : null,
            answer,
            correctAnswer: 'ABCD'[answer],
            explanation: String(q.explanation || '').trim(),
            explanation_bn: String(q.explanation_bn || '').trim() || null,
            explanation_en: String(q.explanation_en || '').trim() || null,
            preparationNote: String(q.preparationNote || '').trim(),
            optionExplanations: q.optionExplanations && typeof q.optionExplanations === 'object'
                ? Object.fromEntries(['A','B','C','D'].map(letter => [letter, String(q.optionExplanations[letter] || '').trim()]).filter(([, value]) => value))
                : null,
            isPreviousYear: Boolean(year) && !/^practice$/i.test(year) || /previous\s*year|বিগত|past\s*year|verified previous/i.test(source)
        };
    }

    getQuestionCategory(q) {
        const explicit = String(q?.category || q?.examCategory || q?.admissionCategory || '').trim().toLowerCase();
        // Dataset/category metadata is authoritative. Never reclassify a Medical
        // dataset row as DU because its source happens to mention "Unit A".
        if (/^(medical|medicine|med|মেডিকেল|মেডিক্যাল)$/.test(explicit)) return 'medical';
        if (/^(du[-_ ]?ka|dhaka[-_ ]?university|ঢাবি|ঢাকা বিশ্ববিদ্যালয়|ঢাকা বিশ্ববিদ্যালয়)$/.test(explicit)) return 'du-ka';

        // Legacy rows without category metadata require an explicit DU identity.
        // A generic "Unit A" phrase alone is not enough to identify Dhaka University.
        const source = String(q?.source || '').toLowerCase();
        if (/ঢাবি|ঢাকা বিশ্ববিদ্যালয়|ঢাকা বিশ্ববিদ্যালয়|dhaka university|\\bdu\\b/.test(source)) return 'du-ka';
        return 'medical';
    }

    populateQuestionBankYearFilter(){
        const select=document.getElementById('question-bank-year'); if(!select)return;
        const years=[...new Set(this.questionBank.map(q=>q.year).filter(y=>y && !/^practice$/i.test(y)))].sort((a,b)=>b.localeCompare(a,undefined,{numeric:true}));
        const preferred=this.bankYear && years.includes(this.bankYear) ? this.bankYear : (years.includes('2026-2027') ? '2026-2027' : 'all');
        select.innerHTML=`<option value="all">${this.t('All Years','সব বছর')}</option>`+years.map(y=>`<option value="${this.escapeHtml(y)}">${this.escapeHtml(y)}${y==='2026-2027'?' — '+this.t('Current Session','চলতি সেশন'):''}</option>`).join('')+`<option value="practice">${this.t('Practice','অনুশীলন')}</option>`;
        this.bankYear=preferred;
        select.value=preferred;
    }

    populateYearFilter() {
        const select = document.getElementById('setup-year');
        if (!select) return;
        const years = [...new Set(this.questionBank.map(q => q.year).filter(y => y && !/^practice$/i.test(y)))]
            .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
        const previous = select.value;
        select.innerHTML = '<option value="all">সব বছর (All Years)</option>';
        years.forEach(year => {
            const option = document.createElement('option');
            option.value = year;
            option.textContent = year;
            select.appendChild(option);
        });
        select.value = years.includes(previous) ? previous : 'all';
    }

    getLocalIdentityKey() {
        const registeredId = String(this.authUser?.uid || '').trim();
        return registeredId || 'guest-pending';
    }

    getScopedLocalStorageKey(prefix) {
        return String(prefix || 'med_local') + '_' + this.getLocalIdentityKey();
    }

    resetServerProgressForIdentity() {
        const identity = this.getLocalIdentityKey();
        if (this.__medicalLocalIdentityKey === identity) return false;
        this.__medicalLocalIdentityKey = identity;
        this.serverExamHistory = null;
        this.__serverProgressOwner = '';
        this.__serverProgressFetchedAt = 0;
        this.__serverProgressLoading = false;
        this.__serverProgressRequestOwner = '';
        this.__serverProgressPromise = null;
        this.__serverProgressPromiseOwner = '';
        this.__serverProgressRequestSequence = (Number(this.__serverProgressRequestSequence) || 0) + 1;
        const profileId = String(this.profile?.uid || this.profile?.userId || '').trim();
        if (this.profile && profileId !== identity) this.profile = null;
        return true;
    }

    getHistoryKey() {
        return this.getScopedLocalStorageKey('med_history');
    }

    escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, ch => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
        }[ch]));
    }

    initAuth() {
        // Resolve Firebase persistence before subscribing to the first auth snapshot.
        // Starting the listener while setPersistence() is still pending can expose a
        // transient null user after returning from the standalone Login route.
        this.authReadyPromise = (async () => {
            try {
                await setPersistence(this.auth, browserLocalPersistence);
            } catch (persistenceError) {
                // Some browsers block persistent storage. Keep observing the live
                // Firebase session rather than incorrectly forcing the visitor state.
                console.warn('Firebase local persistence could not be confirmed:', persistenceError);
            }
            try {
                if (typeof this.auth.authStateReady === 'function') {
                    await this.auth.authStateReady();
                }
            } catch (stateReadyError) {
                console.warn('Firebase initial auth state readiness check failed:', stateReadyError);
            }

            onAuthStateChanged(this.auth, async user => {
                this.authStateResolved = false;
                const activeUser = REGISTERED_ACCOUNT_REQUIRED
                    ? (user && user.isAnonymous !== true ? user : null)
                    : (user || null);
                try {
                    this.setAuthState(activeUser);
                    if (activeUser) await this.loadUserProfile();
                } catch (error) {
                    if (activeUser) this.__initialProfileLoadError = error;
                    console.error('Auth state UI update failed:', error);
                } finally {
                    this.authStateResolved = true;
                    try {
                        window.dispatchEvent(new CustomEvent('student-auth-state-resolved', {
                            detail: { user: activeUser }
                        }));
                    } catch (eventError) {
                        console.warn('Could not dispatch auth-resolved event:', eventError);
                    }
                    // Logged-out visitors stay on the public Dashboard; protected views are gated in showView().
                }
            });
            this.authReady = true;
        })().catch(error => {
            console.error('Firebase initialization error:', error);
            this.setAuthState(null, 'Firebase Authentication could not be initialized. Please sign in with a Registered Account.');
            this.authStateResolved = true;
            try { window.dispatchEvent(new CustomEvent('student-auth-state-resolved', { detail: { user: null, authUnavailable: true } })); } catch (_) {}
            // Public mode remains available when Firebase authentication is unavailable.
        });
        return this.authReadyPromise;
    }

    setAuthState(user, notice = '') {
        this.authUser = user && user.isAnonymous !== true ? user : null;
        this.publicQuestionSet = null;
        // Question data may load before Firebase restores the signed-in account.
        // Recompute public/registered question counts whenever identity changes.
        if (this.questionsLoaded) this.updateSubjectCountsUI();
        this.resetServerProgressForIdentity();
        const button = document.getElementById('authStatusBtn');
        const icon = document.getElementById('authStatusIcon');
        const label = document.getElementById('authStatusLabel');

        if (button && label) {
            if (user) {
                label.textContent = user.displayName || user.email || 'Account';
                button.title = user.email || 'Logged in';
                if (icon) icon.className = 'fa-solid fa-user-check ml-1';
            } else {
                label.textContent = 'লগইন';
                button.title = 'লগইন / রেজিস্টার';
                if (icon) icon.className = 'fa-solid fa-user ml-1';
            }
        }

        const authNotice = document.getElementById('authNotice');
        if (authNotice) {
            if (notice) {
                authNotice.textContent = notice;
                authNotice.classList.remove('hidden');
            } else {
                authNotice.classList.add('hidden');
            }
        }

        const accountEmail = document.getElementById('auth-account-email');
        if (accountEmail) accountEmail.textContent = user?.email || user?.displayName || 'Visitor';
        this.renderAccountProfile();
        // Initial performance data is owned by the startup readiness stage.
        // Later sign-in changes are refreshed by the auth-resolved listener below.
    }

    async signInWithGooglePopup() {
        if (!this.auth) throw new Error('Firebase Authentication is unavailable.');
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        const result = await signInWithPopup(this.auth, provider);
        return result.user || null;
    }

    openAuthModal(mode = this.authUser ? 'account' : 'login') {
        // Guest Mode is paused. Use the dedicated Registered Login/Register routes.
        if (mode === 'login') { if (typeof window.redirectToLogin === 'function') window.redirectToLogin(); return; }
        if (mode === 'register') { if (typeof window.redirectToRegister === 'function') window.redirectToRegister(); return; }
        const modal = document.getElementById('authModal');
        if (!modal) return;
        modal.classList.remove('hidden');
        const msg = document.getElementById('authMessage');
        if (msg) msg.textContent = '';
        this.setAuthMode(mode);
    }

    closeAuthModal() {
        document.getElementById('authModal')?.classList.add('hidden');
    }

    setAuthMode(mode) {
        this.authMode = mode;
        const loginTab = document.getElementById('auth-tab-login');
        const registerTab = document.getElementById('auth-tab-register');
        const nameWrap = document.getElementById('auth-name-wrap');
        const registerFields = document.getElementById('auth-register-fields');
        const submit = document.getElementById('auth-submit');
        const title = document.getElementById('auth-modal-title');
        const form = document.getElementById('auth-form');

        if (mode === 'account') {
            document.getElementById('auth-form')?.classList.add('hidden');
            document.getElementById('auth-account')?.classList.remove('hidden');
            document.getElementById('auth-email')?.setAttribute('disabled', 'disabled');
            return;
        }

        document.getElementById('auth-account')?.classList.add('hidden');
        form?.classList.remove('hidden');
        document.getElementById('auth-email')?.removeAttribute('disabled');

        const isRegister = mode === 'register';
        if (loginTab) loginTab.className = isRegister
            ? 'flex-1 py-2 text-sm font-semibold text-gray-500 hover:text-medical-600'
            : 'flex-1 py-2 text-sm font-semibold text-medical-700 border-b-2 border-medical-600';
        if (registerTab) registerTab.className = isRegister
            ? 'flex-1 py-2 text-sm font-semibold text-medical-700 border-b-2 border-medical-600'
            : 'flex-1 py-2 text-sm font-semibold text-gray-500 hover:text-medical-600';
        if (nameWrap) nameWrap.classList.toggle('hidden', true);
        if (registerFields) registerFields.classList.toggle('hidden', !isRegister);
        if (submit) submit.textContent = isRegister ? 'রেজিস্টার করুন' : 'লগইন করুন';
        if (title) title.textContent = isRegister ? 'নতুন অ্যাকাউন্ট তৈরি করুন' : 'অ্যাকাউন্টে লগইন করুন';
    }

    async handleAuthSubmit(event) {
        event.preventDefault();
        const isRegister = this.authMode === 'register';
        if (!isRegister && !window.confirm('আপনি কি লগইন করতে চান?')) return;
        const message = document.getElementById('authMessage');
        const email = document.getElementById('auth-email')?.value.trim();
        const password = document.getElementById('auth-password')?.value;
        const name = document.getElementById('auth-name')?.value.trim();
        const college = document.getElementById('auth-college')?.value.trim();
        const mobile = document.getElementById('auth-mobile')?.value.trim();
        const studentClass = document.getElementById('auth-class')?.value.trim();
        const bloodGroup = document.getElementById('auth-blood')?.value;

        if (!this.auth) {
            if (message) message.textContent = 'Firebase Authentication কনফিগার করা নেই। Registered Account দিয়ে Login করুন।';
            return;
        }
        if (!email || !password || password.length < 6) {
            if (message) message.textContent = 'সঠিক ইমেইল দিন এবং অন্তত ৬ অক্ষরের পাসওয়ার্ড ব্যবহার করুন।';
            return;
        }
        if (isRegister && (!name || !college || !studentClass)) {
            if (message) message.textContent = 'Sign Up করতে নাম, College ও Batch—তিনটি তথ্যই পূরণ করতে হবে।';
            return;
        }
        if (isRegister && !window.confirm(
            'আপনার দেওয়া Personal Information দিয়ে Registered Account তৈরি করবেন?\n\nনাম: ' + name +
            '\nCollege: ' + college + '\nBatch: ' + studentClass
        )) return;

        this.__medicalRegistrationInProgress = isRegister;
        try {
            // Preserve the current Guest before Firebase changes the active identity.
            try { window.MedGlobalLeague?.preserveActiveGuestForRegisteredLogin?.(); } catch (preserveError) { console.warn('Guest preservation before Registered authentication failed:', preserveError); }
            if (message) message.textContent = 'অনুগ্রহ করে অপেক্ষা করুন...';
            let result;
            if (isRegister) {
                result = await createUserWithEmailAndPassword(this.auth, email, password);
                if (name && result.user) await updateProfile(result.user, { displayName: name });
                this.profile = Object.assign({}, this.profile || {}, {
                    uid: result.user.uid, name: name || result.user.displayName || '',
                    email: email, college: college || '', batch: studentClass || '',
                    class: studentClass || '', mobile: mobile || '', bloodGroup: bloodGroup || ''
                });
                // Supabase is the canonical profile store; new registrations are not written to Firestore.
            } else {
                result = await signInWithEmailAndPassword(this.auth, email, password);
                this.profile = { uid: result.user.uid, name: result.user.displayName || email.split('@')[0], email: email };
            }
            this.closeAuthModal();
            this.setAuthState(result.user);

            // A new account is recorded by the dedicated Medical Sheets API.
            // It sends a Telegram alert once per registered account; normal login is not a notification.
            if (isRegister && window.MedGlobalLeague && typeof window.MedGlobalLeague.registerUser === 'function') {
                try {
                    await window.MedGlobalLeague.registerUser({
                        name: name || result.user.displayName || email.split('@')[0],
                        college: college || '',
                        batch: studentClass || '',
                        avatar: ''
                    });
                    if (message) message.textContent = 'অ্যাকাউন্ট তৈরি হয়েছে এবং Medical profile সংরক্ষিত হয়েছে।';
                } catch (apiError) {
                    console.warn('[Medical API] Registration profile will retry after auth resolves:', apiError);
                    if (message) message.textContent = 'অ্যাকাউন্ট তৈরি হয়েছে; Medical profile sync আবার চেষ্টা করা হবে।';
                }
            }
        } catch (error) {
            console.error('Authentication error:', error);
            if (message) message.textContent = this.friendlyAuthError(error);
        } finally {
            this.__medicalRegistrationInProgress = false;
            if (this.authUser) {
                this.authStateResolved = true;
                try { window.dispatchEvent(new CustomEvent('student-auth-state-resolved', { detail: { user: this.authUser } })); } catch (_) {}
            }
        }
    }

    async logout() {
        // Route every app/sidebar logout through the same visible confirmation dialog.
        // The dialog itself calls signOut(auth) only after the user confirms.
        if (typeof window.handleLogout === 'function') {
            window.handleLogout();
            return;
        }

        // Safe fallback only if the global confirmation handler has not loaded.
        if (!window.confirm('আপনি কি সত্যিই আপনার অ্যাকাউন্ট থেকে লগআউট করতে চান?')) return;
        try {
            if (this.auth) await signOut(this.auth);
            this.closeAuthModal();
            window.location.reload();
        } catch (error) {
            console.error('Logout error:', error);
            const message = document.getElementById('authMessage');
            if (message) message.textContent = this.friendlyAuthError(error);
        }
    }

    continueAsGuest() {
        // Compatibility shim: Guest Mode is paused; direct visitors to Registered Login.
        if (typeof window.redirectToLogin === 'function') window.redirectToLogin();
    }

    friendlyAuthError(error) {
        const code = error?.code || '';
        const map = {
            'auth/invalid-email': 'ইমেইল ঠিকানাটি সঠিক নয়।',
            'auth/user-not-found': 'এই ইমেইলে কোনো অ্যাকাউন্ট পাওয়া যায়নি।',
            'auth/wrong-password': 'পাসওয়ার্ড সঠিক নয়।',
            'auth/email-already-in-use': 'এই ইমেইল দিয়ে ইতিমধ্যে অ্যাকাউন্ট আছে।',
            'auth/weak-password': 'পাসওয়ার্ড আরও শক্তিশালী করুন (কমপক্ষে ৬ অক্ষর)।',
            'auth/too-many-requests': 'অনেকবার চেষ্টা করা হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।',
            'auth/network-request-failed': 'নেটওয়ার্ক সমস্যা হয়েছে। ইন্টারনেট সংযোগ পরীক্ষা করুন।'
        };
        return map[code] || error?.message || 'Authentication ব্যর্থ হয়েছে।';
    }

    t(en, bn) { return this.language === 'en' ? (en ?? bn) : (bn ?? en); }
    applyLanguage() {
        document.documentElement.lang = 'en';
        document.body.classList.add('lang-en');
    }
    localizedSubject(subject) { const m={biology:'Biology',chemistry:'Chemistry',physics:'Physics',english:'English',gk:'General Knowledge'}; return m[subject]||subject; }
    localizedSource(source) { if(/previous|verified/i.test(source)) return 'Previous Year'; if(/model/i.test(source)) return 'Model Test'; return source; }
    getLocalizedQuestionText(q) { return this.language === 'en' && q.question_en ? q.question_en : q.question; }
    getLocalizedOption(q,i) { const key='ABCD'[i]; if(this.language === 'en' && Array.isArray(q.options_en) && q.options_en[i]) return q.options_en[i]; return Array.isArray(q.options) ? (q.options[i]||'') : (q.options?.[key]||''); }

    getQuestionOptionExplanation(q, index) {
        const letter = 'ABCD'[index];
        const stored = q?.optionExplanations && q.optionExplanations[letter];
        if (stored) return String(stored);
        if (index === q?.answer) return String(q?.explanation_bn || q?.explanation_en || q?.explanation || '');
        return '';
    }

    getQuestionOptionAnalysisHTML(q) {
        const letters = ['A','B','C','D'];
        const mainExplanation = String(
            q?.explanation_bn || q?.explanation_en || q?.explanation || ''
        ).trim();
        if (!mainExplanation) return '';

        const hasCompleteOptionAnalysis = Boolean(q?.optionExplanations) &&
            letters.every(letter => String(q.optionExplanations[letter] || '').trim());

        const preparationNote = String(q?.preparationNote || '').trim();
        const preparationMarkup = preparationNote && !mainExplanation.includes(preparationNote)
            ? `<aside class="mat-option-analysis__prep"><span>টপিক রিভিশন</span><p>${this.escapeHtml(preparationNote)}</p></aside>`
            : '';

        const answerValue = q?.answer ?? q?.correctAnswer;
        const correctIndex = Number.isInteger(answerValue)
            ? answerValue
            : letters.indexOf(String(answerValue || '').toUpperCase());

        // Question Bank stores options as an A/B/C/D object, while older
        // question sources may use an array. Normalize both formats before rendering.
        const reviewOptions = Array.isArray(q?.options)
            ? q.options
            : letters.map(letter => q?.options?.[letter] ?? '');
        const rows = hasCompleteOptionAnalysis
            ? reviewOptions
                .map((option, index) => ({ option, index }))
                .filter(({ index }) => index !== correctIndex)
                .map(({ index }) => {
                    const letter = letters[index];
                    return `<article class="mat-option-analysis__item">
                        <div class="mat-option-analysis__top">
                            <span class="mat-option-analysis__letter">${letter}</span>
                            <span class="mat-option-analysis__choice">${this.escapeHtml(this.getLocalizedOption(q,index))}</span>
                        </div>
                        <p class="mat-option-analysis__explanation">${this.escapeHtml(this.getQuestionOptionExplanation(q,index))}</p>
                    </article>`;
                }).join('')
            : '';

        const optionAnalysisMarkup = hasCompleteOptionAnalysis
            ? `<div class="mat-option-analysis__heading">
                    <div>
                        <span class="mat-option-analysis__eyebrow">OPTION ANALYSIS</span>
                        <h4>ভুল তিনটি Option-এর ব্যাখ্যা</h4>
                    </div>
                </div>
                <div class="mat-option-analysis__list">${rows}</div>`
            : '';

        return `<section class="mat-option-analysis" aria-label="${hasCompleteOptionAnalysis ? 'প্রশ্নের ব্যাখ্যা ও ভুল তিনটি Option-এর বিশ্লেষণ' : 'প্রশ্নের ব্যাখ্যা'}">
            <div class="mat-option-analysis__main">
                <span class="mat-option-analysis__main-label">ব্যাখ্যা</span>
                <p>${this.escapeHtml(mainExplanation)}</p>
            </div>
            ${preparationMarkup}
            ${optionAnalysisMarkup}
        </section>`;
    }

        renderQuestionIfCurrent(idx){ if(this.examState.currentIndex===idx && this.examActive) this.renderQuestion(); else if(!document.getElementById('view-previous')?.classList.contains('hidden')) this.renderPreviousQuestions(); }

    showPreviousYears() { if (!this.requireRegisteredAccess('previous year questions')) return; this.previousCategory=null; this.previousSelectedYear=null; document.getElementById('previous-browser')?.classList.add('hidden'); this.showView('previous'); this.renderPreviousYearList(); }
    renderPreviousYearList() {
        const el=document.getElementById('previous-year-list');
        if(!el) return;
        if(!this.previousCategory) {
            const categories=[{id:'du-ka',title:'ঢাবি (ক) ইউনিট প্রশ্ন'},{id:'medical',title:'মেডিকেল প্রশ্ন'}];
            el.replaceChildren(...categories.map(item=>{
                const count=this.questionBank.filter(q=>q.isPreviousYear && this.getQuestionCategory(q)===item.id).length;
                const button=document.createElement('button'); button.type='button';
                button.className='p-5 text-right rounded-2xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 hover:border-medical-500 shadow-sm';
                button.addEventListener('click',()=>{
                    this.previousCategory=item.id;
                    const categoryPath=item.id==='medical'?'medical':'dhaka-university';
                    this.setPreparationRoute('/exams/previous-year-questions/'+categoryPath+'/','previous',item.id,{action:'previous',category:item.id});
                    this.renderPreviousYearList();
                });
                const heading=document.createElement('div'); heading.className='text-lg font-extrabold text-gray-900 dark:text-white'; heading.textContent=item.title;
                const countLabel=document.createElement('div'); countLabel.className='text-xs text-medical-600 mt-2'; countLabel.textContent=count?`${count}টি প্রশ্ন`:'প্রশ্ন এখনো যোগ করা হয়নি';
                button.append(heading,countLabel); return button;
            }));
            return;
        }
        const years=[...new Set(this.questionBank.filter(q=>q.year && q.isPreviousYear && this.getQuestionCategory(q)===this.previousCategory).map(q=>q.year))]
            .sort((a,b)=>b.localeCompare(a,undefined,{numeric:true}));
        const fragment=document.createDocumentFragment();
        const backButton=document.createElement('button');
        backButton.type='button'; backButton.className='col-span-full justify-self-start text-sm font-bold text-medical-600 hover:underline';
        backButton.textContent='← ক্যাটাগরি নির্বাচন';
        backButton.addEventListener('click',()=>{this.previousCategory=null;this.renderPreviousYearList();});
        fragment.appendChild(backButton);
        if (!years.length) {
            const empty=document.createElement('p'); empty.className='col-span-full rounded-xl border border-dashed border-gray-300 dark:border-gray-700 p-5 text-sm text-gray-500';
            empty.textContent='এই ক্যাটাগরিতে এখনো কোনো Previous Year প্রশ্ন যোগ করা হয়নি।'; fragment.appendChild(empty);
        }
        years.forEach(year => {
            const count=this.questionBank.filter(q=>q.year===year&&q.isPreviousYear&&this.getQuestionCategory(q)===this.previousCategory).length;
            const button=document.createElement('button');
            button.type='button';
            button.className='previous-year-card text-right rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 hover:border-medical-500 shadow-sm';
            button.addEventListener('click',()=>this.selectPreviousYear(year));

            const eyebrow=document.createElement('div');
            eyebrow.className='previous-year-card__eyebrow text-[10px] text-gray-500';
            eyebrow.textContent='Previous Year';

            const heading=document.createElement('div');
            heading.className='previous-year-card__year text-base font-extrabold text-gray-900 dark:text-white';
            heading.textContent=String(year);

            const countLabel=document.createElement('div');
            countLabel.className='previous-year-card__count text-[10px] text-medical-600';
            countLabel.textContent=this.t(`${count} questions`,`${count}টি প্রশ্ন`);

            button.append(eyebrow,heading,countLabel);
            fragment.appendChild(button);
        });
        el.replaceChildren(fragment);
    }
    selectPreviousYear(year, updateUrl = true) {
        this.previousSelectedYear=year;
        this.previousShowAnswers=false;
        if(updateUrl&&this.previousCategory){
            const categoryPath=this.previousCategory==='medical'?'medical':'dhaka-university';
            this.setPreparationRoute('/exams/previous-year-questions/'+categoryPath+'/'+encodeURIComponent(year)+'/','previous',this.previousCategory,{action:'previous',category:this.previousCategory,year:String(year)});
        }
        document.getElementById('previous-browser')?.classList.remove('hidden');
        this.renderPreviousQuestions();
    }
    togglePreviousAnswers(){ this.previousShowAnswers=!this.previousShowAnswers; this.renderPreviousQuestions(); }
    renderPreviousQuestions(){
        if(!this.previousSelectedYear) return;
        const qs=this.questionBank.filter(q=>q.year===this.previousSelectedYear&&q.isPreviousYear&&(!this.previousCategory||this.getQuestionCategory(q)===this.previousCategory));
        document.getElementById('previous-selected-year').textContent=this.t(`Previous Year ${this.previousSelectedYear}`,`বিগত বছর ${this.previousSelectedYear}`);
        document.getElementById('previous-count').textContent=this.t(`${qs.length} questions — read-only mode`,`${qs.length}টি প্রশ্ন — শুধু দেখার জন্য`);
        document.getElementById('previous-answer-toggle').textContent=this.previousShowAnswers?this.t('Hide Answers & Explanations','উত্তর ও ব্যাখ্যা লুকান'):this.t('Show Answers & Explanations','উত্তর ও ব্যাখ্যা দেখুন');
        const box=document.getElementById('previous-question-list');
        box.innerHTML='';
        qs.forEach((q,i)=>{
            const card=document.createElement('article');
            card.className='bg-white dark:bg-gray-800 rounded-2xl p-5 border border-gray-200 dark:border-gray-700';
            const opts=q.options.map((o,j)=>`<div class="p-3 rounded-xl bg-gray-50 dark:bg-gray-700/50 text-sm"><b>${'ABCD'[j]}.</b> ${this.escapeHtml(this.getLocalizedOption(q,j))}</div>`).join('');
            const optionAnalysis=this.getQuestionOptionAnalysisHTML(q);
            const explanation=this.escapeHtml(q.explanation_bn||q.explanation_en||q.explanation||'');
            card.innerHTML=`<div class="flex justify-between gap-3 mb-3"><span class="text-xs font-bold text-medical-600">${this.escapeHtml(this.localizedSubject(q.subject))}</span><span class="text-xs text-gray-500">${this.escapeHtml(q.year)} • ${this.t('Previous Year','পূর্ববর্তী বছর')}</span></div><h3 class="font-bold text-gray-900 dark:text-white leading-relaxed">${i+1}. ${this.escapeHtml(this.getLocalizedQuestionText(q))}</h3><div class="grid gap-2 mt-4">${opts}</div>${this.previousShowAnswers?`<div class="mt-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 p-3 text-sm text-emerald-800 dark:text-emerald-300"><b>${this.t('Correct Answer','সঠিক উত্তর')}:</b> ${q.correctAnswer}${optionAnalysis||`<br>${explanation}`}</div>`:''}`;
            box.appendChild(card);
        });
    }
    startPreviousYearQuiz(){ if (!this.requireRegisteredAccess('exam')) return; if(!this.previousSelectedYear) return; this.setup.mode='previousQuiz'; this.setup.subject='all'; this.setup.questionsCount=this.questionBank.filter(q=>q.year===this.previousSelectedYear&&q.isPreviousYear).length; this.setup.durationMins=Math.max(1,Math.ceil(this.setup.questionsCount*0.6)); const ss=document.getElementById('setup-subject'); if(ss) ss.value='all'; const ys=document.getElementById('setup-year'); if(ys) ys.value=this.previousSelectedYear; this.prepareExamFromSetup(); }

    async loadUserProfile(){
        if (!this.authUser) return null;
        try {
            let loaded = null;
            if (window.MedGlobalLeague && typeof window.MedGlobalLeague.getProfile === 'function') {
                const response = await window.MedGlobalLeague.getProfile();
                loaded = response && response.user ? response.user : null;
            }
            this.profile = loaded || { name: this.authUser.displayName || '', email: this.authUser.email || '' };

            // One-time compatibility import: read the old Firestore profile only when
            // Supabase is available but the local migration marker is absent. New writes
            // always go to Supabase; Firestore is never updated by this path.
            const migrationKey = 'mat_supabase_profile_import_v1_' + this.authUser.uid;
            let migrated = false;
            try { migrated = localStorage.getItem(migrationKey) === '1'; } catch (_) {}
            if (!migrated && this.firestore) {
                try {
                    const snap = await getDoc(doc(this.firestore, 'students', this.authUser.uid));
                    if (snap && snap.exists()) {
                        const legacy = snap.data() || {};
                        const patch = {};
                        ['name','college','batch','avatar','mobile','bloodGroup'].forEach(key => {
                            const oldValue = legacy[key] || (key === 'batch' ? legacy.class : '');
                            if (oldValue && !this.profile[key]) patch[key] = String(oldValue);
                        });
                        if (Object.keys(patch).length && window.MedGlobalLeague?.updateProfile) {
                            const updated = await window.MedGlobalLeague.updateProfile(patch);
                            if (updated) this.profile = updated;
                        }
                    }
                    try { localStorage.setItem(migrationKey, '1'); } catch (_) {}
                } catch (legacyError) {
                    // Supabase remains available; retry the one-time import on a later login.
                    console.warn('[Profile migration] Legacy Firestore import deferred:', legacyError);
                }
            }
            this.__initialProfileLoadError = null;
            try { window.dispatchEvent(new CustomEvent('student-profile-loaded', { detail: { uid: this.authUser.uid } })); } catch (_) {}
            return this.profile;
        } catch (e) {
            this.__initialProfileLoadError = e;
            console.warn('Supabase profile load failed', e);
            throw e;
        }
    }

    async syncFirebaseStudentProfile(fields = {}) {
        // Backward-compatible entry point: always persist through the canonical
        // Supabase profile adapter instead of updating only this browser snapshot.
        if (!this.authUser) return false;
        if (!window.MedGlobalLeague || typeof window.MedGlobalLeague.updateProfile !== 'function') {
            throw new Error('Profile sync service is not ready. Please try again.');
        }
        const safeFields = {};
        ['name','college','batch','class','mobile','bloodGroup','avatar'].forEach(key => {
            if (Object.prototype.hasOwnProperty.call(fields,key)) safeFields[key === 'class' ? 'batch' : key] = fields[key];
        });
        const saved = await window.MedGlobalLeague.updateProfile(safeFields);
        if (!saved) throw new Error('Profile changes were not confirmed by the server.');
        this.profile = Object.assign({}, this.profile || {}, saved, {
            uid: this.authUser.uid,
            userId: saved.userId || this.authUser.uid,
            email: this.authUser.email || (this.profile && this.profile.email) || ''
        });
        // Firebase Auth displayName is a convenience label only; the profile
        // record above remains authoritative if this secondary update fails.
        if (safeFields.name && String(this.authUser.displayName || '') !== String(safeFields.name)) {
            try { await updateProfile(this.authUser,{displayName:String(safeFields.name).slice(0,80)}); }
            catch (error) { console.warn('[Profile sync] Firebase Auth display name mirror failed:', error); }
        }
        this.__profileMirrorPending = false;
        return this.profile;
    }

    getDemoLeaderboardRows(){ return []; }
    getLocalLeaderboardRows(){
        if(window.MedGlobalLeague && typeof window.MedGlobalLeague.getCachedRows === 'function') return window.MedGlobalLeague.getCachedRows();
        return [];
    }
    setLocalLeaderboardRows(rows){
        if(window.MedGlobalLeague && typeof window.MedGlobalLeague.saveCache === 'function') return window.MedGlobalLeague.saveCache(rows);
        return Array.isArray(rows) ? rows.filter(x => x && !x.isDemo) : [];
    }
    getLeaderboardCache(){ return null; }
    setLeaderboardCache(){ return false; }
    getLeaderboardSyncQueue(){ return []; }
    setLeaderboardSyncQueue(){ return false; }
    queueLeaderboardSync(){ return false; }
    getLeaderboardRowTime(row){ return Number(row && row.updatedAtMs || 0); }
    mergeLeaderboardRows(remoteRows=[]){
        return (Array.isArray(remoteRows) ? remoteRows : []).filter(row => row && !row.isDemo)
            .slice().sort((a,b) => Number(b.rankPoints ?? b.points ?? 0) - Number(a.rankPoints ?? a.points ?? 0));
    }
    renderLeaderboardRows(rows){
        const body=document.getElementById('leaderboard-body'); if(!body)return;
        const safe=(Array.isArray(rows)?rows:[]).slice().sort((a,b)=>Number(b.points||0)-Number(a.points||0));
        this.updateProfileRanks(safe);
        const podium=document.getElementById('leaderboard-podium');
        const me=document.getElementById('leaderboard-me');
        body.innerHTML='';
        if(podium) podium.innerHTML='';
        if(me){ me.innerHTML=''; me.classList.add('hidden'); }
        if(!safe.length){ body.innerHTML=`<tr><td colspan="5" class="py-12 text-center text-sm text-gray-500">এখনও কোনো leaderboard data নেই। Challenge Quiz সম্পন্ন করলে এখানে দেখা যাবে।</td></tr>`; return; }
        const top=safe.slice(0,3);
        if(podium){
            podium.innerHTML=top.map((x,i)=>`<article class="podium-card podium-${i+1}" data-uid="${this.escapeHtml(x.uid||'')}"><div class="podium-medal">${['🥇','🥈','🥉'][i]}</div><div class="podium-avatar">${this.escapeHtml((x.name||'S').charAt(0).toUpperCase())}</div><strong>${this.escapeHtml(x.name||'Student')}</strong><span>${Number(x.points||0)} Points</span><small>${Number(x.accuracy||0).toFixed(1)}% Accuracy</small></article>`).join('');
        }
        safe.forEach((x,i)=>{
            const tr=document.createElement('tr');
            tr.className=`leader-row ${this.authUser?.uid===x.uid?'is-me':''}`;
            tr.dataset.uid = String(x.uid || '');
            tr.innerHTML=`<td class="py-4 px-3"><div class="leader-person"><span class="leader-avatar">${this.escapeHtml((x.name||'S').charAt(0).toUpperCase())}</span><span><b>${this.escapeHtml(x.name||'Student')}</b>${this.authUser?.uid===x.uid?'<em>YOU</em>':''}</span></div></td><td class="py-4 px-3">${this.escapeHtml(x.college||'—')}</td><td class="py-4 px-3">${x.quizzes||0}</td><td class="py-4 px-3">${Number(x.accuracy||0).toFixed(1)}%</td><td class="leader-rank-points py-4 px-3"><strong class="leader-rank-number">${i+1}</strong><small class="leader-points-label">${Number(x.points||0)} Points</small></td>`;
            body.appendChild(tr);
        });
        const mine=this.authUser?.uid ? safe.find(x=>x.uid===this.authUser.uid) : null;
        if(me && mine){ me.classList.remove('hidden'); me.innerHTML=`<div><span>Your Position</span><strong>#${safe.indexOf(mine)+1}</strong></div><div><b>${this.escapeHtml(mine.name||'Student')}</b><small>${Number(mine.accuracy||0).toFixed(1)}% accuracy • ${Number(mine.points||0)} points</small></div>`; }
    }
    updateProfileRanks(rows=[]) {
        const liveEl=document.getElementById('profile-live-rank');
        const bestEl=document.getElementById('profile-best-rank');
        const uid=this.getLocalIdentityKey();
        const safe=(Array.isArray(rows)?rows:[]).slice().sort((a,b)=>Number(b.rankPoints??b.points??0)-Number(a.rankPoints??a.points??0));
        const index=safe.findIndex(row=>row.uid===uid);
        const ownProfile=this.profile||{};
        const ownRow=safe.find(row=>row.uid===uid||row.userId===uid);
        const currentRank=String(ownProfile.weeklyRank||ownRow?.weeklyRank||ownProfile.rank||ownRow?.rank||'').trim();
        const highestRank=String(ownProfile.highestRank||currentRank||'').trim();
        if(liveEl)liveEl.textContent=currentRank||'—';
        if(bestEl)bestEl.textContent=highestRank||'—';
        const mine=safe.find(row=>row.uid===uid);
        const points=Math.max(0,Number(mine?.rankPoints??mine?.points??0));
        const progress=Math.max(0,Math.min(100,Math.round((points%150)/150*100)));
        const bar=document.querySelector('.league-progress span');
        const track=document.querySelector('.league-progress[role="progressbar"]');
        if(bar)bar.style.width=progress+'%';
        if(track)track.setAttribute('aria-valuenow',String(progress));
    }

    async recordLeaderboardResult(meta={}){
        if(window.MedGlobalLeague && typeof window.MedGlobalLeague.recordLeaderboardResult === 'function') {
            return window.MedGlobalLeague.recordLeaderboardResult(meta);
        }
        this.showLeaderboardStatus('Global leaderboard adapter loading — result not sent yet.', true);
        return false;
    }
    async syncLeaderboardUser(){ return false; }
    async syncPendingLeaderboard(){
        if(window.MedGlobalLeague && typeof window.MedGlobalLeague.flushPending === 'function') return window.MedGlobalLeague.flushPending();
        return false;
    }
    async loadLeaderboard(silent=false){
        if (!this.isRegisteredAccount()) return false;
        if(window.MedGlobalLeague && typeof window.MedGlobalLeague.loadLeaderboard === 'function') return window.MedGlobalLeague.loadLeaderboard(silent);
        return false;
    }
        showLeaderboardStatus(msg,error){const el=document.getElementById('leaderboard-status');if(!el)return;el.textContent=msg;el.className=`mb-4 rounded-xl p-3 text-sm ${error?'bg-red-50 text-red-700 dark:bg-red-950/30 dark:text-red-300':'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300'}`;}

    // Question Bank + Practice
    setPreparationRoute(path, view, category = null, route = null) {
        const normalizedPath = path.endsWith('/') ? path : path + '/';
        if (window.location.pathname === normalizedPath) return;
        const previousState = history.state && typeof history.state === 'object' ? history.state : {};
        history.replaceState({
            ...previousState,
            matAppSnapshot: {
                view: this.currentView,
                bankCategory: this.bankCategory,
                bankSubject: this.bankSubject,
                bankYear: this.bankYear
            }
        }, '', window.location.href);
        history.pushState({
            app: true,
            matPreparationRoute: true,
            view,
            category,
            matRoute: route
        }, '', normalizedPath);
        // Keep navigation seamless: refresh shared data quietly without reloading the document.
        if (typeof this.refreshQuestionBankInBackground === 'function') {
            this.refreshQuestionBankInBackground();
        }
    }

    navigateAppRoute(path, route) {
        const normalizedPath = path.endsWith('/') ? path : path + '/';
        if (window.location.pathname === normalizedPath) {
            this.activateAppRoute(route);
            return;
        }
        this.setPreparationRoute(normalizedPath, route.view || route.action, null, route);
        this.activateAppRoute(route);
    }

    triggerAppControl(selector) {
        const control = document.querySelector(selector);
        if (!control) return;
        const inlineHandler = control.getAttribute('onclick');
        if (inlineHandler) control.removeAttribute('onclick');
        control.click();
        if (inlineHandler) control.setAttribute('onclick', inlineHandler);
    }

    activateAppRoute(route) {
        if (!route) return;
        switch (route.action) {
            case 'model-test': this.setupExamQuick('model'); break;
            case 'previous':
                this.showPreviousYears();
                if (route.category) {
                    this.__initialQuestionBankPromise?.then(() => {
                        this.previousCategory = route.category;
                        this.renderPreviousYearList();
                        if (route.year) this.selectPreviousYear(route.year, false);
                    }).catch(error => console.error('Previous-year route load failed:', error));
                }
                break;
            case 'leaderboard': this.openLeaderboard(); break;
            case 'notifications': this.triggerAppControl('#mat-notifications-nav'); break;
            case 'view': this.showView(route.view); break;
            case 'coming-soon': if (typeof window.matShowComingSoon === 'function') window.matShowComingSoon(route.feature); break;
            case 'feedback': this.triggerAppControl('[data-open-site-feedback]'); break;
            case 'contact':
                this.showView('home');
                window.setTimeout(() => document.getElementById('contact')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
                break;
            case 'admin-management':
                if (typeof window.openMatAdminManagementDashboard === 'function') window.openMatAdminManagementDashboard();
                else this.showView('home');
                break;
            default: if (route.view) this.showView(route.view);
        }
    }

    navigateHome() {
        this.setPreparationRoute('/', 'home');
        this.showView('home');
    }

    navigatePreparationView(view) {
        const routes = {
            home: '/preparation/',
            'question-bank': '/preparation/question-bank/',
            practice: '/preparation/practice/',
            syllabus: '/preparation/syllabus/',
            'medical-hsc-info': '/preparation/medical-information/'
        };
        const route = routes[view];
        if (!route) return;
        this.setPreparationRoute(route, view);
        if (view === 'question-bank') this.openQuestionBank('history');
        else if (view === 'practice') this.openPracticeBrowser('history');
        else this.showView(view);
    }

    openQuestionBank(mode='view'){
        if (mode === 'view') this.setPreparationRoute('/preparation/question-bank/', 'question-bank');
        this.bankMode=mode; this.bankCategory=null; this.bankSearch=''; this.bankSubject='all'; this.bankYear=this.questionBank.some(q=>q.year==='2026-2027')?'2026-2027':'all';
        this.bankVisibleCount=this.bankPageSize; this.bankRenderedCount=0; this.__bankFilterSignature=null;
        const searchInput=document.getElementById('question-bank-search'); if(searchInput)searchInput.value='';
        const subjectFilter=document.getElementById('question-bank-subject'); if(subjectFilter)subjectFilter.value='all';
        const yearFilter=document.getElementById('question-bank-year'); if(yearFilter)yearFilter.value=this.bankYear;
        this.showView(mode==='practice'?'practice':'question-bank');
        if(mode==='practice'){ this.startPractice(); return; }
        // Startup already refreshes the bank globally. Reuse that result instead of
        // showing a second loading cycle every time the user visits Q.Bank.
        if(this.questionsLoaded){ this.renderQuestionBankCategoryPicker(); return; }
        if(this.__initialQuestionBankPromise){
            this.__initialQuestionBankPromise.then(()=>{
                if(this.questionsLoaded){
                    this.updateSubjectCountsUI(); this.updateSetupUI();
                    this.renderPracticeBrowser(); this.renderQuestionBankCategoryPicker();
                }
            }).catch(error=>{
                this.setDataStatus('error',error.message||'Question Bank could not be loaded।');
                // The startup promise stays rejected after a failed first request.
                // Retry with a fresh request when the student opens Question Bank.
                if(!this.questionsLoaded) this.refreshQuestionBank();
            });
            return;
        }
        this.refreshQuestionBank();
    }
    renderQuestionBankCategoryPicker(){
        const picker=document.getElementById('question-bank-category-picker');
        const content=document.getElementById('question-bank-content');
        if(!picker||!content) return;
        picker.classList.remove('hidden'); content.classList.add('hidden');
        const categories=[{id:'du-ka',title:'ঢাবি (ক) ইউনিট প্রশ্ন'},{id:'medical',title:'মেডিকেল প্রশ্ন'}];
        picker.replaceChildren(...categories.map(item=>{
            const count=this.getAccessibleQuestionBank().filter(q=>this.getQuestionCategory(q)===item.id).length;
            const button=document.createElement('button'); button.type='button';
            button.className='p-3 sm:p-4 text-left rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 hover:border-medical-500 shadow-sm transition-colors';
            if(count===0){button.disabled=true;button.classList.add('opacity-60','cursor-not-allowed');}else{button.addEventListener('click',()=>{
                const route = item.id === 'medical'
                    ? '/preparation/admission/medical/'
                    : '/preparation/admission/dhaka-university/a-unit/';
                this.setPreparationRoute(route, 'question-bank', item.id);
                this.bankCategory=item.id;this.bankSubject='all';this.bankYear='all';this.updateQuestionBankFilters();picker.classList.add('hidden');content.classList.remove('hidden');this.renderQuestionBank();
            });}
            const heading=document.createElement('div'); heading.className='text-base sm:text-lg font-extrabold text-gray-900 dark:text-white'; heading.textContent=item.title;
            const countLabel=document.createElement('div'); countLabel.className='text-xs text-medical-600 mt-1'; countLabel.textContent=`${count}টি প্রশ্ন`;
            button.append(heading,countLabel); return button;
        }));
    }
    updateQuestionBankFilters(){
        const categoryQuestions=this.getAccessibleQuestionBank().filter(q=>!this.bankCategory||this.getQuestionCategory(q)===this.bankCategory);
        const subjectFilter=document.getElementById('question-bank-subject');
        const yearFilter=document.getElementById('question-bank-year');
        if(subjectFilter){
            const subjects=[...new Set(categoryQuestions.map(q=>q.subject).filter(Boolean))].sort();
            subjectFilter.replaceChildren(new Option(this.t('All Subjects','সব বিষয়'),'all'));
            subjects.forEach(subject=>subjectFilter.add(new Option(this.localizedSubject(subject),subject)));
            subjectFilter.value=this.bankSubject='all';
        }
        if(yearFilter){
            const years=[...new Set(categoryQuestions.map(q=>q.year).filter(Boolean))].sort((a,b)=>b.localeCompare(a,undefined,{numeric:true}));
            yearFilter.replaceChildren(new Option(this.t('All Years','সকল বছর'),'all'));
            years.forEach(year=>yearFilter.add(new Option(year,year)));
            yearFilter.value=this.bankYear='all';
        }
        this.__bankFilterSignature=null;
    }
    getAccessibleQuestionBank() {
        if (this.authUser && this.authUser.isAnonymous !== true) return this.questionBank;
        if (!Array.isArray(this.publicQuestionSet) || !this.publicQuestionSet.length) {
            const byId = new Map(this.questionBank.map(question => [String(question.id), question]));
            let savedIds = [];
            try { savedIds = JSON.parse(sessionStorage.getItem('mat_public_question_ids_v1') || '[]'); } catch (_) {}
            let selected = Array.isArray(savedIds) ? savedIds.map(id => byId.get(String(id))).filter(Boolean) : [];
            if (selected.length !== Math.min(PUBLIC_QUESTION_LIMIT, this.questionBank.length)) {
                const pool = [...this.questionBank];
                for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
                selected = pool.slice(0, PUBLIC_QUESTION_LIMIT);
                try { sessionStorage.setItem('mat_public_question_ids_v1', JSON.stringify(selected.map(question => String(question.id)))); } catch (_) {}
            }
            this.publicQuestionSet = selected;
        }
        return this.publicQuestionSet;
    }
    isRegisteredAccount() { return Boolean(this.authUser && this.authUser.isAnonymous !== true); }
    requireRegisteredAccess(feature) {
        if (this.isRegisteredAccount()) return true;
        let modal = document.getElementById('mat-login-required-modal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'mat-login-required-modal';
            modal.className = 'fixed inset-0 z-[10000] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm';
            modal.setAttribute('role', 'presentation');
            modal.innerHTML = '<section role="dialog" aria-modal="true" aria-labelledby="mat-login-required-title" class="w-full max-w-md rounded-3xl border border-white/15 bg-white p-6 shadow-2xl dark:bg-slate-900"><div class="mb-4 flex items-start justify-between gap-4"><div><span class="text-xs font-bold uppercase tracking-wider text-emerald-600">Account required</span><h2 id="mat-login-required-title" class="mt-2 text-2xl font-extrabold text-slate-900 dark:text-white">Login to continue</h2></div><button type="button" data-mat-login-close class="rounded-xl p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Close">✕</button></div><p class="text-sm leading-6 text-slate-600 dark:text-slate-300">এই ফিচারটি ব্যবহার করতে Registered Account দিয়ে Login করুন। Dashboard ও ৫০টি Practice Question ব্যবহার করতে Login প্রয়োজন নেই।</p><div class="mt-6 flex gap-3"><button type="button" data-mat-login-close class="flex-1 rounded-xl border border-slate-300 px-4 py-3 font-bold text-slate-700 dark:border-slate-700 dark:text-slate-200">Cancel</button><a href="./login/" class="flex-1 rounded-xl bg-emerald-600 px-4 py-3 text-center font-extrabold text-white">Login / Register</a></div></section>';
            modal.addEventListener('click', event => { if (event.target === modal || event.target.closest('[data-mat-login-close]')) modal.remove(); });
            document.body.appendChild(modal);
            modal.querySelector('[data-mat-login-close]')?.focus();
        }
        return false;
    }
    getFilteredBank(){
        let qs=[...this.getAccessibleQuestionBank()];
        if(this.bankCategory && this.bankCategory!=='all') qs=qs.filter(q=>this.getQuestionCategory(q)===this.bankCategory);
        if(this.bankSubject!=='all')qs=qs.filter(q=>q.subject===this.bankSubject);
        if(this.bankYear!=='all')qs=qs.filter(q=>q.year===this.bankYear);
        if(this.bankSearch.trim()){const s=this.bankSearch.trim().toLowerCase();qs=qs.filter(q=>[q.question,q.question_bn,q.question_en,q.source,q.subject,q.year].join(' ').toLowerCase().includes(s));}
        return qs;
    }
    renderQuestionBank(append = false){
        const list = document.getElementById('question-bank-list');
        if (!list) return;

        const questions = this.getFilteredBank();
        const filterSignature = [this.bankCategory, this.bankSubject, this.bankYear, this.bankSearch.trim().toLowerCase()].join('|');
        if (filterSignature !== this.__bankFilterSignature) {
            this.__bankFilterSignature = filterSignature;
            this.bankVisibleCount = this.bankPageSize;
            this.bankRenderedCount = 0;
            append = false;
        }

        const startIndex = append ? this.bankRenderedCount : 0;
        const visibleCount = Math.min(this.bankVisibleCount, questions.length);
        const count = document.getElementById('question-bank-count');
        if (count) {
            count.textContent = this.t(
                `${questions.length} questions found`,
                `${questions.length} questions found`
            );
        }

        if (!append) list.replaceChildren();
        const fragment = document.createDocumentFragment();

        for (let index = startIndex; index < visibleCount; index++) {
            const question = questions[index];
            const card = document.createElement('article');
            const answerId = `bank-answer-${index + 1}`;
            card.className = 'bank-card';

            const options = question.options.map((option, optionIndex) =>
                `<div class="bank-option"><b>${'ABCD'[optionIndex]}</b><span lang="bn">${this.escapeHtml(this.getLocalizedOption(question, optionIndex))}</span></div>`
            ).join('');

            const explanation = this.language === 'en'
                ? (question.explanation_en || question.explanation || '')
                : (question.explanation_bn || question.explanation || '');
            const explanationLanguage = this.language === 'en' && question.explanation_en ? 'en' : 'bn';

            card.innerHTML = `
                <div class="bank-meta">
                    <span>${this.escapeHtml(this.localizedSubject(question.subject))}</span>
                    <span>${this.escapeHtml(question.year || this.t('Practice', 'Practice'))}</span>
                </div>
                <h3 lang="bn">${index + 1}. ${this.escapeHtml(this.getLocalizedQuestionText(question))}</h3>
                <div class="bank-options">${options}</div>
                <button class="bank-answer-btn" type="button" aria-expanded="false" aria-controls="${answerId}">
                    ${this.t('Show Answers & Explanations', 'উত্তর ও ব্যাখ্যা দেখুন')}
                </button>
                <div id="${answerId}" class="bank-answer hidden">
                    <strong>${this.t('Correct Answer', 'Correct Answer')}:</strong> ${question.correctAnswer}
                    ${this.getQuestionOptionAnalysisHTML(question) || `<br><span lang="${explanationLanguage}">${this.escapeHtml(explanation)}</span>`}
                </div>`;

            const answerButton = card.querySelector('.bank-answer-btn');
            const answerPanel = card.querySelector('.bank-answer');
            answerButton.addEventListener('click', () => {
                const expanded = answerPanel.classList.toggle('hidden') === false;
                answerButton.setAttribute('aria-expanded', String(expanded));
                answerButton.textContent = expanded
                    ? this.t('Hide Answers & Explanations', 'উত্তর ও ব্যাখ্যা লুকান')
                    : this.t('Show Answers & Explanations', 'উত্তর ও ব্যাখ্যা দেখুন');
            });
            fragment.appendChild(card);
        }

        if (!questions.length) {
            list.innerHTML = `
                <div class="empty-state">
                    <i class="fa-solid fa-magnifying-glass"></i>
                    <h3>${this.t('No questions found', 'No questions found')}</h3>
                    <p>${this.t('Try another filter or search term.', 'Try another filter or search term.')}</p>
                </div>`;
        } else if (fragment.childNodes.length) {
            list.appendChild(fragment);
        }

        this.bankRenderedCount = visibleCount;
        const pagination = document.getElementById('question-bank-pagination');
        const paginationLabel = document.getElementById('question-bank-pagination-label');
        const loadMoreButton = document.getElementById('question-bank-load-more');
        if (pagination) pagination.hidden = !questions.length || visibleCount >= questions.length;
        if (paginationLabel) {
            paginationLabel.textContent = this.t(
                `Showing ${visibleCount} of ${questions.length} questions`,
                `Showing ${visibleCount} of ${questions.length} questions`
            );
        }
        if (loadMoreButton) {
            const remaining = Math.max(0, questions.length - visibleCount);
            loadMoreButton.textContent = this.t(
                `Load ${Math.min(this.bankPageSize, remaining)} More Questions`,
                `Load ${Math.min(this.bankPageSize, remaining)} More Questions`
            );
            loadMoreButton.setAttribute('aria-label', this.t(
                `Load more questions. ${remaining} remaining.`,
                `Load more questions. ${remaining} remaining.`
            ));
        }
    }

    loadMoreBankQuestions(){
        const total = this.getFilteredBank().length;
        if (this.bankVisibleCount >= total) return;
        this.bankVisibleCount = Math.min(total, this.bankVisibleCount + this.bankPageSize);
        this.renderQuestionBank(true);
    }

    // Browser mode is independent of quiz mode. It never starts a timer or marks answers.
    renderPracticeBrowser(){
        const list=document.getElementById('practice-browser-list');
        if(!list)return;
        const countEl=document.getElementById('practice-browser-count');
        if(!this.questionsLoaded || !this.questionBank.length){
            list.innerHTML=`<div class="empty-state"><i class="fa-solid fa-book-open"></i><h3>${this.t('Questions are loading','প্রশ্ন লোড হচ্ছে')}</h3><p>${this.t('Check that questions.json is available if this message remains.','এই বার্তা থেকে গেলে questions.json ফাইলটি আছে কি না দেখুন।')}</p></div>`;
            if(countEl)countEl.textContent=this.t('Loading questions…','Loading questions…');
            return;
        }
        const questions=[...this.getAccessibleQuestionBank()];
        if(countEl)countEl.textContent=this.t(`${questions.length} questions`,`মোট ${questions.length}টি প্রশ্ন`);
        const frag=document.createDocumentFragment();
        questions.forEach((q,i)=>{
            const card=document.createElement('article');
            card.className='bank-card';
            const options=q.options.map((_,j)=>`<div class="bank-option"><b>${'ABCD'[j]}</b><span>${this.escapeHtml(this.getLocalizedOption(q,j))}</span></div>`).join('');
            const explanation=this.language==='en'?(q.explanation_en||q.explanation||''):(q.explanation_bn||q.explanation||'');
            const optionAnalysis=this.getQuestionOptionAnalysisHTML(q);
            card.innerHTML=`<div class="bank-meta"><span>${this.escapeHtml(this.localizedSubject(q.subject))}</span><span>${this.escapeHtml(q.year||this.t('Practice','প্র্যাকটিস'))}</span></div><h3>${i+1}. ${this.escapeHtml(this.getLocalizedQuestionText(q))}</h3><div class="bank-options">${options}</div><button class="bank-answer-btn" type="button">${this.t('Show Answers & Explanations','উত্তর ও ব্যাখ্যা দেখুন')}</button><div class="bank-answer hidden"><strong>${this.t('Correct Answer','সঠিক উত্তর')}:</strong> ${this.escapeHtml(q.correctAnswer)}${optionAnalysis|| (explanation?`<br>${this.escapeHtml(explanation)}`: '')}</div>`;
            const answer=card.querySelector('.bank-answer');
            const button=card.querySelector('.bank-answer-btn');
            button.addEventListener('click',()=>{
                const opening=answer.classList.contains('hidden');
                answer.classList.toggle('hidden',!opening);
                button.textContent=opening?this.t('Hide Answers & Explanations','উত্তর ও ব্যাখ্যা লুকান'):this.t('Show Answers & Explanations','উত্তর ও ব্যাখ্যা দেখুন');
            });
            frag.appendChild(card);
        });
        list.replaceChildren(frag);
    }

    openPracticeBrowser(mode='view'){
        if (mode === 'view') this.setPreparationRoute('/preparation/practice/', 'practice');
        if(this.practiceTimerInterval){clearInterval(this.practiceTimerInterval);this.practiceTimerInterval=null;}
        this.practiceSession=null;
        const browser=document.getElementById('practice-browser');
        const quiz=document.getElementById('practice-quiz-view');
        if(browser)browser.hidden=false;
        if(quiz)quiz.hidden=true;
        this.showView('practice');
        this.renderPracticeBrowser();
    }

    startPracticeFromBrowser(){
        if (!this.requireRegisteredAccess('practice quiz')) return;
        if(!this.questionsLoaded || !this.questionBank.length){
            this.showDataError('Question Bank has not loaded yet. কিছুক্ষণ পরে আবার চেষ্টা করুন।');
            return;
        }
        this.openQuestionBank('practice');
        const browser=document.getElementById('practice-browser');
        const quiz=document.getElementById('practice-quiz-view');
        if(browser)browser.hidden=true;
        if(quiz)quiz.hidden=false;
    }

    startPractice(){
        if (!this.requireRegisteredAccess('practice quiz')) return;
        if (this.practiceTimerInterval) {
            clearInterval(this.practiceTimerInterval);
        }

        const qs=this.questionBank.filter(q=>q.source && !/^verified previous/i.test(q.source) && !q.isPreviousYear);
        const pool = qs.length ? qs : this.questionBank; 
        this.showView('practice');
        
        const selected=[...pool].sort(()=>Math.random()-.5).slice(0, Math.min(10, pool.length));
        
        this.markQuestionsSeen(selected);
        
        this.practiceSession={
            questions: selected,
            index: 0,
            answers: [],
            marks: 0,
            showAnswer: false,
            timeLeft: 600
        }; 

        this.renderPractice();
        this.startPracticeTimer();
    }

    startPracticeTimer() {
        if (this.practiceTimerInterval) clearInterval(this.practiceTimerInterval);

        this.practiceTimerInterval = setInterval(() => {
            if (!this.practiceSession) {
                clearInterval(this.practiceTimerInterval);
                return;
            }

            if (this.practiceSession.timeLeft > 0) {
                this.practiceSession.timeLeft--;
                this.updatePracticeTimerUI();
            } else {
                clearInterval(this.practiceTimerInterval);
                this.practiceTimerInterval = null;
                alert('সময় শেষ! আপনার প্র্যাকটিস সেশন শেষ হয়েছে।');
                this.finishPractice(true);
            }
        }, 1000);
    }

    updatePracticeTimerUI() {
        const timerEl = document.getElementById('practice-timer');
        if (!timerEl || !this.practiceSession) return;

        const mins = Math.floor(this.practiceSession.timeLeft / 60);
        const secs = this.practiceSession.timeLeft % 60;
        timerEl.innerText = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }

    renderPractice(){
        const s=this.practiceSession,q=s?.questions?.[s.index]; if(!q)return;
        const root=document.getElementById('practice-question'); if(!root)return;
        const chosen=s.answers[s.index];
        
        this.updatePracticeTimerUI();

        root.innerHTML=`<div class="practice-meta"><span>${this.localizedSubject(q.subject)}</span><span>প্রশ্ন ${s.index+1} / ${s.questions.length}</span></div><h2>${s.index+1}. ${this.escapeHtml(this.getLocalizedQuestionText(q))}</h2><div class="practice-options">${q.options.map((o,j)=>`<button class="practice-option ${chosen!==undefined?(j===q.answer?'correct':j===chosen?'wrong':''):''}" ${chosen!==undefined?'disabled':''} data-i="${j}"><span>${'ABCD'[j]}</span>${this.escapeHtml(this.getLocalizedOption(q,j))}</button>`).join('')}</div>${chosen!==undefined?`<div class="practice-feedback ${chosen===q.answer?'ok':'bad'}"><strong>${chosen===q.answer?this.t('Correct — +1 practice mark','সঠিক — +১ practice mark'):this.t('Not correct — 0 mark','সঠিক নয় — ০ mark')}</strong><p>${this.escapeHtml(this.language==='en'?(q.explanation_en||q.explanation||''):(q.explanation||''))}</div>`:''}`;
        root.querySelectorAll('.practice-option').forEach(btn=>btn.onclick=()=>this.answerPractice(Number(btn.dataset.i)));
        document.getElementById('practice-score').textContent=String(s.marks);
        document.getElementById('practice-progress').textContent=this.t(`Question ${s.index+1} of ${s.questions.length}`,`প্রশ্ন ${s.index+1} / ${s.questions.length}`);
    }

    answerPractice(i){
        const s=this.practiceSession;
        if(!s||s.answers[s.index]!==undefined)return;
        s.answers[s.index]=i;
        this.markQuestionPracticed(s.questions[s.index]);
        if(i===s.questions[s.index].answer){
            s.marks++;
            this.markQuestionCoveredIfCorrect(s.questions[s.index],i);
        }
        this.renderPractice();
    }

    finishPractice(timeExpired=false){
        const s=this.practiceSession;
        if(!s)return;
        if(this.practiceTimerInterval){clearInterval(this.practiceTimerInterval);this.practiceTimerInterval=null;}
        const root=document.getElementById('practice-question');
        const timer=document.getElementById('practice-timer');
        const progress=document.getElementById('practice-progress');
        if(timeExpired&&timer)timer.textContent='00:00';
        if(progress)progress.textContent=this.t('Practice complete', 'প্র্যাকটিস সম্পন্ন');
        if(root){
            root.innerHTML=`<div class="rounded-2xl border border-emerald-200 dark:border-emerald-900 bg-white dark:bg-gray-800 p-6 text-center"><div class="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"><i class="fa-solid fa-check text-2xl"></i></div><h2 class="text-xl font-extrabold text-gray-900 dark:text-white">${this.t('Practice complete','প্র্যাকটিস সম্পন্ন')}</h2><p class="mt-2 text-sm text-gray-600 dark:text-gray-300">${this.t(`Your score: ${s.marks} / ${s.questions.length}`,`আপনার স্কোর: ${s.marks} / ${s.questions.length}`)}</p><button id="practice-back-browser" type="button" class="mt-5 rounded-xl bg-emerald-600 px-5 py-3 font-bold text-white hover:bg-emerald-700">${this.t('Back to Practice Browser','Practice Browser-এ ফিরুন')}</button></div>`;
            document.getElementById('practice-back-browser')?.addEventListener('click',()=>this.openPracticeBrowser());
        }
        this.practiceSession=null;
    }

    nextPractice(){
        const s=this.practiceSession;
        if(!s) return;
        if(s.index < s.questions.length - 1){
            s.index++;
            this.renderPractice();
        } else {
            this.finishPractice(false);
        }
    }

    prevPractice(){
        const s=this.practiceSession;
        if(s&&s.index>0){
            s.index--;
            this.renderPractice();
        }
    }

    initButtonFeedback() {
        if (this._buttonFeedbackBound) return;
        this._buttonFeedbackBound = true;

        // Delegated feedback works for buttons that are rendered later too.
        document.addEventListener('click', (event) => {
            const target = event.target instanceof Element
                ? event.target.closest('button, [role="button"], input[type="button"], input[type="submit"]')
                : null;
            if (!target || target.disabled ||
                target.getAttribute('aria-disabled') === 'true' ||
                target.id === 'theme-toggle' ||
                target.closest('[data-suppress-action-feedback]')) return;

            target.classList.remove('button-action-feedback');
            void target.offsetWidth;
            target.classList.add('button-action-feedback');
            window.setTimeout(() => target.classList.remove('button-action-feedback'), 650);
        }, true);
    }

    toggleTheme() {
        this.currentTheme = this.currentTheme === 'light' ? 'dark' : 'light';
        localStorage.setItem('med_theme', this.currentTheme);
        this.applyTheme(true);
        this.renderAccountProfile();
    }

    applyTheme(animateIcon = false) {
        const isDark = this.currentTheme === 'dark';
        document.documentElement.classList.toggle('dark', isDark);
        document.documentElement.dataset.theme = this.currentTheme;

        // Make the selected theme unmistakable: sun for light, moon for dark.
        const themeButtons = document.querySelectorAll('button[onclick*="toggleTheme"]');
        const icon = isDark
            ? '<i class="fa-solid fa-moon theme-toggle-icon" aria-hidden="true"></i>'
            : '<i class="fa-solid fa-sun theme-toggle-icon" aria-hidden="true"></i>';
        themeButtons.forEach((themeToggle) => {
            const isFloatingToggle = themeToggle.id === 'theme-toggle';
            themeToggle.innerHTML = isFloatingToggle ? icon : icon + ' Toggle theme';
            themeToggle.title = isDark ? 'Switch to light mode' : 'Switch to dark mode';
            themeToggle.setAttribute('aria-label', themeToggle.title);
            themeToggle.setAttribute('aria-pressed', String(isDark));
            themeToggle.dataset.themeState = isDark ? 'dark' : 'light';
            if (animateIcon) {
                const themeIcon = themeToggle.querySelector('.theme-toggle-icon');
                if (themeIcon) themeIcon.classList.add('theme-icon-animate');
            }
        })
    }

    toggleMobileMenu() {
        const menu = document.getElementById('mobileMenu');
        menu.classList.toggle('hidden');
    }

    showProfile() {
        // Profile opens in place. Do not move the page when opening avatar tools.
        this.showView('profile');
        this.loadProgressStats();
    }

    openProfile() {
        this.showProfile();
    }

    openAccountProfile() {
        this.showView('account');
        this.renderAccountProfile();
    }

    renderAccountProfile() {
        const user = this.authUser || null;
        const name = document.getElementById('account-profile-name');
        const email = document.getElementById('account-profile-email');
        const status = document.getElementById('account-profile-status');
        const theme = document.getElementById('account-theme-status');
        const profile = window.app?.profile || {};
        const profileAccountType = String(profile.accountType || '').toUpperCase();
        const profileUid = String(profile.userId || profile.uid || '');
        const activeUid = String(user?.uid || '');
        const profileMatchesUser = !profileUid || !activeUid || profileUid === activeUid;
        const hasActiveGuestToken = (() => {
            try { return !!localStorage.getItem('med_sheet_guest_token_v1') && !localStorage.getItem('med_guest_session_expired_v1'); }
            catch (_) { return false; }
        })();
        // A backend-confirmed Registered profile overrides a stale anonymous/Guest auth snapshot.
        const isGuestProfile = profileAccountType === 'REGISTERED'
            ? false
            : (user ? user.isAnonymous === true : profileAccountType === 'GUEST' && hasActiveGuestToken);
        const hasGuestSession = Boolean(window.MedGlobalLeague && profile && isGuestProfile && hasActiveGuestToken);
        const isRegisteredUser = Boolean(user && !isGuestProfile);
        const isAdminAccount = (profile.isAdmin === true && profileMatchesUser) ||
            (window.__matVerifiedAdmin === true && window.__matVerifiedAdminUid === activeUid);
        const identity = isAdminAccount || isRegisteredUser ? 'registered' : 'visitor';

        if (name) name.textContent = user?.displayName || (user?.email ? user.email.split('@')[0] : 'Visitor');
        if (email) email.textContent = user
            ? (user.email || user.displayName || 'Registered account')
            : 'Sign in to manage and sync your profile';
        if (status) {
            status.textContent = isRegisteredUser ? 'Registered account' : 'Not signed in';
            status.className = isRegisteredUser
                ? 'inline-flex mt-3 rounded-full px-3 py-1 text-xs font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200'
                : 'inline-flex mt-3 rounded-full px-3 py-1 text-xs font-bold bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-100';
        }
        if (theme) theme.textContent = this.currentTheme === 'dark' ? 'Dark mode is active' : 'Light mode is active';

        const accountAuthTarget = document.getElementById('account-profile-auth-target');
        if (accountAuthTarget) {
            accountAuthTarget.innerHTML = isRegisteredUser
                ? '<button type="button" class="account-auth-button account-auth-logout" onclick="window.handleLogout()"><i class="fa-solid fa-right-from-bracket" aria-hidden="true"></i> Log out</button>'
                : '<button type="button" class="account-auth-button account-auth-login" onclick="window.redirectToLogin()"><i class="fa-solid fa-right-to-bracket" aria-hidden="true"></i> Sign in</button>';
        }

        matSetAccountDeletionContext_({
            user,
            identity,
            authReady: Boolean(user || this.authStateResolved),
            isAdmin: isAdminAccount,
            guestEligible: false
        });

        // Only show the registered-account delete action after the backend confirms
        // this user is not an Admin/Super Admin. Unknown roles stay hidden.
        const deletionState = matAccountDeletionState_;
        if (identity === 'registered' && user && !isAdminAccount &&
            deletionState.role !== 'non-admin' && deletionState.role !== 'admin' &&
            !deletionState.roleCheckInFlight) {
            const uid = String(user.uid);
            deletionState.roleCheckInFlight = true;
            matSyncAccountDangerZoneVisibility_();
            (async () => {
                try {
                    const endpoint = String(window.MED_LEADERBOARD_API_URL || '').trim();
                    const liveUser = auth.currentUser;
                    if (!endpoint || !liveUser || liveUser.uid !== uid) {
                        throw new Error('Account role could not be verified.');
                    }
                    const idToken = await liveUser.getIdToken();
                    const response = await fetch(endpoint, {
                        method: 'POST',
                        mode: 'cors',
                        credentials: 'omit',
                        cache: 'no-store',
                        headers: { 'Accept': 'application/json,text/plain,*/*', 'Content-Type': 'text/plain;charset=utf-8' },
                        body: JSON.stringify({ action: 'adminBootstrapStatus', idToken })
                    });
                    const result = await response.json();
                    if (!response.ok || result.success === false) {
                        throw new Error(result.error || 'Account role could not be verified.');
                    }
                    if (auth.currentUser?.uid !== uid || deletionState.userId !== uid) return;

                    const currentProfile = window.app?.profile || {};
                    const currentProfileUid = String(currentProfile.userId || currentProfile.uid || '');
                    const verifiedAdmin = result.isAdmin === true || result.isSuperAdmin === true ||
                        (currentProfile.isAdmin === true && (!currentProfileUid || currentProfileUid === uid));
                    if (verifiedAdmin) {
                        if (window.app?.profile && (!currentProfileUid || currentProfileUid === uid)) {
                            window.app.profile.isAdmin = true;
                        }
                        window.__matVerifiedAdmin = true;
                        window.__matVerifiedAdminUid = uid;
                        matSetAccountDeletionRole_(uid, 'admin');
                    } else {
                        matSetAccountDeletionRole_(uid, 'non-admin');
                    }
                } catch (error) {
                    if (auth.currentUser?.uid === uid && deletionState.userId === uid) {
                        matSetAccountDeletionRole_(uid, 'unknown');
                        console.warn('[Account deletion] Account role could not be verified; self-deletion remains hidden:', error);
                    }
                }
            })();
        }

        refreshGuestDeletionCard();
        matSyncAccountDangerZoneVisibility_();
    }

    openAccountAuth(mode = 'login') {
        if (REGISTERED_ACCOUNT_REQUIRED) {
            if (mode === 'register') {
                if (typeof window.redirectToRegister === 'function') window.redirectToRegister();
                return;
            }
            if (mode === 'account' && this.authUser && this.authUser.isAnonymous !== true) {
                this.openAuthModal('account');
                return;
            }
            if (typeof window.redirectToLogin === 'function') window.redirectToLogin();
            return;
        }
        // Reversible legacy Guest flow remains available when the account-mode flag is restored.
        if (mode === 'login') {
            const hasGuest = !!localStorage.getItem('med_sheet_guest_token_v1') &&
                !localStorage.getItem('med_guest_session_expired_v1');
            if (!this.authUser && !hasGuest && window.MedVisitorAccess &&
                typeof window.MedVisitorAccess.open === 'function') window.MedVisitorAccess.open();
            else if (typeof window.redirectToLogin === 'function') window.redirectToLogin();
            return;
        }
        if (mode === 'register') {
            if (window.MedVisitorAccess && typeof window.MedVisitorAccess.openSignupForm === 'function') window.MedVisitorAccess.openSignupForm();
            else if (typeof window.redirectToRegister === 'function') window.redirectToRegister();
            return;
        }
        const hasGuest = String(window.app?.profile?.accountType || '').toUpperCase() === 'GUEST';
        if (mode === 'account' && (this.authUser || hasGuest)) {
            this.openAuthModal('account');
            return;
        }
        if (typeof window.redirectToLogin === 'function') window.redirectToLogin();
    }

    showView(viewName, force = false) {
        const publicViews = ['home', 'question-bank', 'practice', 'syllabus', 'medical-hsc-info'];
        if (!publicViews.includes(viewName) && !this.requireRegisteredAccess(viewName)) return;
        if (this.examActive && !this.examState.submitted && !force && viewName !== 'exam') {
            this.confirmSubmitExam('navigation');
            return;
        }
        this.currentView = viewName;
        if (viewName !== 'practice' && this.practiceTimerInterval) {
            clearInterval(this.practiceTimerInterval);
            this.practiceTimerInterval = null;
            this.practiceSession = null;
        }
        this.views.forEach(v => {
            const el = document.getElementById(`view-${v}`);
            if (el) {
                const visible = v === viewName;
                el.classList.toggle('hidden', !visible);
                el.setAttribute('aria-hidden', visible ? 'false' : 'true');
                if (visible) {
                    el.classList.remove('view-reenter');
                    void el.offsetWidth;
                    el.classList.add('view-reenter');
                }
            }
        });
        document.body.classList.toggle('exam-active', viewName === 'exam');
        if (viewName === 'exam') { history.pushState({ exam: true }, '', '#exam'); }
        // Keep the current viewport. Navigation changes the visible view only;
        // users decide when and where the document itself should scroll.
    }

    openSetupView() {
        this.showView('setup');
    }

    setupExamQuick(mode) {
        if (!this.requireRegisteredAccess('exam')) return;
        this.setSetupMode(mode);
        if (mode === 'previous') { this.showPreviousYears(); return; }
        this.showView('setup');
    }

    startChallenge() { if (!this.requireRegisteredAccess('exam')) return; this.setup.mode='challenge'; this.setup.subject='all'; this.setup.questionsCount=20; this.setup.durationMins=10; const ys=document.getElementById('setup-year'); if(ys) ys.value='all'; this.prepareExamFromSetup(); }

    startSubjectExam(subjectKey) {
        if (!this.requireRegisteredAccess('exam')) return;
        this.setup.mode = 'random';
        this.setup.subject = subjectKey;
        this.setup.questionsCount = 20;
        this.setup.durationMins = 20;
        const subjectSelect = document.getElementById('setup-subject');
        if (subjectSelect) subjectSelect.value = subjectKey;
        this.prepareExamFromSetup();
    }

    setSetupCategory(category) {
        if (!this.setup || typeof this.setup !== 'object') this.setup = { mode: 'model', subject: 'all', questionsCount: 50, durationMins: 30 };
        this.setup.examCategory = ['du-ka', 'medical', 'both'].includes(category) ? category : 'both';
        return this.setup.examCategory;
    }

    setSetupMode(mode) {
        if (!this.setup || typeof this.setup !== 'object') this.setup = { mode: 'model', subject: 'all', questionsCount: 50, durationMins: 30 };
        this.setup.mode = mode;
        this.setup.examCategory = this.setup.examCategory || 'both';
        ['random', 'model', 'previous'].forEach(m => {
            const btn = document.getElementById(`setup-mode-${m}`);
            if (btn) {
                if (m === mode) {
                    btn.className = "mode-select-btn py-2.5 px-3 text-xs sm:text-sm font-bold rounded-xl border border-medical-600 bg-medical-50 dark:bg-medical-900/40 text-medical-700 dark:text-medical-300 text-center";
                } else {
                    btn.className = "mode-select-btn py-2.5 px-3 text-xs sm:text-sm font-semibold rounded-xl border border-gray-300 dark:border-gray-600 text-center hover:bg-gray-50 dark:hover:bg-gray-700";
                }
            }
        });
    }

    setSetupQuestions(count) {
        this.setup.questionsCount = count;
        this.updateSetupUI();
    }

    setSetupDuration(mins) {
        this.setup.durationMins = mins;
        this.updateSetupUI();
    }

    updateSetupUI() {
        const subjectSelect = document.getElementById('setup-subject');
        if (subjectSelect) subjectSelect.value = this.setup.subject || 'all';
        const yearSelect = document.getElementById('setup-year');
        if (yearSelect && !yearSelect.value) yearSelect.value = 'all';
        this.setSetupMode(this.setup.mode);

        const qBtns = document.querySelectorAll('.q-count-btn');
        qBtns.forEach(btn => {
            const val = parseInt(btn.innerText.trim());
            if (val === this.setup.questionsCount) {
                btn.className = "q-count-btn py-2 text-xs sm:text-sm font-bold rounded-xl border-2 border-medical-600 bg-medical-50 dark:bg-medical-900/40 text-medical-700 dark:text-medical-300 text-center shadow-sm";
            } else {
                btn.className = "q-count-btn py-2 text-xs sm:text-sm font-bold rounded-xl border border-gray-300 dark:border-gray-600 text-center hover:bg-gray-50 dark:hover:bg-gray-700";
            }
        });

        const tBtns = document.querySelectorAll('.time-btn');
        tBtns.forEach(btn => {
            const val = parseInt(btn.innerText.replace(/[^0-9]/g, ''));
            if (val === this.setup.durationMins) {
                btn.className = "time-btn py-2 text-xs sm:text-sm font-bold rounded-xl border-2 border-medical-600 bg-medical-50 dark:bg-medical-900/40 text-medical-700 dark:text-medical-300 text-center shadow-sm";
            } else {
                btn.className = "time-btn py-2 text-xs sm:text-sm font-bold rounded-xl border border-gray-300 dark:border-gray-600 text-center hover:bg-gray-50 dark:hover:bg-gray-700";
            }
        });
    }

    updateSubjectCountsUI() {
        const accessibleQuestions = this.getAccessibleQuestionBank();
        const subjects = ['biology', 'chemistry', 'physics', 'english', 'gk'];
        subjects.forEach(sub => {
            const count = accessibleQuestions.filter(q => q.subject === sub).length;
            const el = document.getElementById(`count-subject-${sub}`);
            if (el) el.innerText = `${count} টি প্রশ্ন`;
        });
        const totalEl = document.getElementById('dash-total-questions');
        if (totalEl) totalEl.innerText = `${accessibleQuestions.length}+`;
    }

    getSeenQuestionKey() { return this.getScopedLocalStorageKey('med_seen_questions'); }
    getSeenQuestionIds() {
        try { const raw=JSON.parse(localStorage.getItem(this.getSeenQuestionKey())||'[]'); return new Set(Array.isArray(raw)?raw.map(String):[]); } catch { return new Set(); }
    }
    saveSeenQuestionIds(set) { localStorage.setItem(this.getSeenQuestionKey(), JSON.stringify([...set])); }
    markQuestionsSeen(questions) { const seen=this.getSeenQuestionIds(); questions.forEach(q=>{ if(q?.id!=null) seen.add(String(q.id)); }); this.saveSeenQuestionIds(seen); }
    getUnseenPool(pool) { const seen=this.getSeenQuestionIds(); return pool.filter(q=>q?.id!=null && !seen.has(String(q.id))); }

    getAnsweredQuestionKey() { return this.getScopedLocalStorageKey('med_answered_questions'); }
    getPracticedQuestionKey() { return this.getScopedLocalStorageKey('med_practiced_questions'); }
    getPracticedQuestionIds() {
        try { const raw = JSON.parse(localStorage.getItem(this.getPracticedQuestionKey()) || '[]'); return new Set(Array.isArray(raw) ? raw.map(String) : []); } catch { return new Set(); }
    }
    markQuestionPracticed(question) {
        if (!question || question.id == null) return;
        const practiced = this.getPracticedQuestionIds();
        practiced.add(String(question.id));
        localStorage.setItem(this.getPracticedQuestionKey(), JSON.stringify([...practiced]));
    }
    resetCoverage() {
        localStorage.removeItem(this.getAnsweredQuestionKey());
        this.loadProgressStats();
    }
    clearCoverage() { this.resetCoverage(); }
    getAnsweredQuestionIds() {
        try {
            const raw = JSON.parse(localStorage.getItem(this.getAnsweredQuestionKey()) || '[]');
            return new Set(Array.isArray(raw) ? raw.map(String) : []);
        } catch { return new Set(); }
    }
    markQuestionAnswered(question) {
        if (!question || question.id == null) return;
        const answered = this.getAnsweredQuestionIds();
        answered.add(String(question.id));
        localStorage.setItem(this.getAnsweredQuestionKey(), JSON.stringify([...answered]));
        this.loadProgressStats();
    }
    markQuestionCoveredIfCorrect(question, selectedIndex) {
        if (question && selectedIndex === question.answer) this.markQuestionAnswered(question);
    }

    shuffleQuestionsAndOptions(pool, count) {
        let filtered = [...pool];
        if (this.setup.mode === 'previousQuiz') {
            // A Previous Year paper must use the selected year's full validated question set.
            // Do not let stale setup dropdown filters silently reduce the paper.
            filtered = filtered.filter(q => q.year === this.previousSelectedYear);
        } else {
            if (this.setup.mode === 'model' && this.setup.examCategory && this.setup.examCategory !== 'both') {
                filtered = filtered.filter(q => this.getQuestionCategory(q) === this.setup.examCategory);
            }
            const subjectSelect = document.getElementById('setup-subject');
            const selectedSubject = subjectSelect ? subjectSelect.value : this.setup.subject;
            const yearSelect = document.getElementById('setup-year');
            const selectedYear = yearSelect ? yearSelect.value : 'all';
            if (selectedSubject && selectedSubject !== 'all') filtered = filtered.filter(q => q.subject === selectedSubject);
            if (selectedYear && selectedYear !== 'all') filtered = filtered.filter(q => q.year === selectedYear);
            if (this.setup.mode === 'previous') filtered = filtered.filter(q => q.isPreviousYear && q.year);
            if (this.setup.mode === 'challenge') filtered = filtered.filter(q => q.source && !/^practice$/i.test(q.year || '') );
        }
        if (!filtered.length) { this.showDataError('এই ফিল্টারে কোনো বৈধ প্রশ্ন পাওয়া যায়নি।'); return []; }
        for (let i=filtered.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[filtered[i],filtered[j]]=[filtered[j],filtered[i]];}
        return filtered.slice(0,Math.min(count,filtered.length)).map(q=>{
            const optionsWithIndex=q.options.map((text,idx)=>({text,isCorrect:idx===q.answer}));
            for(let i=optionsWithIndex.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[optionsWithIndex[i],optionsWithIndex[j]]=[optionsWithIndex[j],optionsWithIndex[i]];}
            return {...q,options:optionsWithIndex.map(o=>o.text),answer:optionsWithIndex.findIndex(o=>o.isCorrect)};
        });
    }

    startExamWithConfig() { this.prepareExamFromSetup(); }

    prepareExamFromSetup() {
        if (!this.requireRegisteredAccess('exam')) return;
        if (!this.questionsLoaded || !this.questionBank.length) { this.showDataError('Question Bank has not loaded yet.'); return; }
        const selectedYear = this.setup.mode === 'previousQuiz'
            ? this.previousSelectedYear
            : (document.getElementById('setup-year')?.value || 'all');
        // Keep the exam pool tied to the selected academic year. Previously, the
        // year was saved only as metadata while questions were shuffled from the
        // entire bank, allowing questions from other sessions to appear.
        let eligibleQuestions = this.setup.mode === 'previousQuiz'
            ? this.questionBank.filter(q => q.year === selectedYear && q.isPreviousYear && (!this.previousCategory || this.getQuestionCategory(q) === this.previousCategory))
            : [...this.questionBank];
        if (this.setup.mode === 'model' && this.setup.examCategory && this.setup.examCategory !== 'both') {
            eligibleQuestions = eligibleQuestions.filter(q => this.getQuestionCategory(q) === this.setup.examCategory);
        }
        if (this.setup.mode !== 'challenge' && selectedYear !== 'all') {
            eligibleQuestions = eligibleQuestions.filter(q => q.year === selectedYear);
        }
        if (this.setup.mode !== 'challenge' && this.setup.subject && this.setup.subject !== 'all') {
            eligibleQuestions = eligibleQuestions.filter(q => q.subject === this.setup.subject);
        }
        const count = this.setup.mode === 'previousQuiz'
            ? eligibleQuestions.length
            : (this.setup.mode === 'challenge' ? 20 : this.setup.questionsCount);
        if (!eligibleQuestions.length) {
            this.showDataError(selectedYear !== 'all'
                ? `নির্বাচিত ${selectedYear} শিক্ষাবর্ষে এই সেটিংসের জন্য কোনো প্রশ্ন পাওয়া যায়নি।`
                : 'এই সেটিংসের জন্য কোনো প্রশ্ন পাওয়া যায়নি।');
            return;
        }
        const questions = this.shuffleQuestionsAndOptions(eligibleQuestions, count);
        if (!questions.length) return;
        const examYear = this.setup.mode === 'previousQuiz' ? this.previousSelectedYear : selectedYear;
        this.preparedExam = { questions, mode: this.setup.mode, subject: this.setup.subject, year: examYear, durationMins: this.setup.durationMins };
        this.renderExamIntro();
        this.showView('exam-intro');
    }

    renderExamIntro() {
        const cfg = this.preparedExam;
        const title = cfg.mode === 'challenge' ? this.t('Medical Challenge','মেডিকেল চ্যালেঞ্জ') : (cfg.mode === 'previous' || cfg.mode === 'previousQuiz') ? `${this.t('Previous Year Exam','বিগত বছরের পরীক্ষা')} — ${cfg.year}` : this.t('Exam Instructions','পরীক্ষার নির্দেশনা');
        document.getElementById('exam-intro-title').textContent = title;
        document.getElementById('exam-intro-subtitle').textContent = this.t('Read the rules before you start. Your timer begins only after you press Start Exam.','শুরু করার আগে নিয়মগুলো পড়ে নিন। Start Exam চাপার পরই সময় গণনা শুরু হবে।');
        document.getElementById('exam-intro-start').textContent = this.t('Start Exam','পরীক্ষা শুরু করুন');
        const rules = cfg.mode === 'previousQuiz'
            ? [
                this.t(`Previous Year paper: ${cfg.year} only`, `বিগত বছরের প্রশ্নপত্র: শুধু ${cfg.year} সালের প্রশ্ন`),
                this.t(`All ${cfg.questions.length} questions from the selected year are included`, `নির্বাচিত বছরের সব ${cfg.questions.length}টি প্রশ্ন থাকবে`),
                this.t(`Time limit: ${cfg.durationMins} minutes`, `সময়: ${cfg.durationMins} মিনিট`),
                this.t('+1 for correct, −0.25 for wrong, 0 for skipped', 'সঠিক +১, ভুল −০.২৫, স্কিপ ০'),
                this.t('All exams earn 5 RP and 8 XP per final-score point; exams with 30+ questions also earn a separate weighted PB bonus', 'সব পরীক্ষায় প্রতি final score-এ ৫ RP ও ৮ XP; ৩০+ প্রশ্নে আলাদা weighted PB bonus'),
                this.t('Time ending submits automatically', 'সময় শেষ হলে পরীক্ষা স্বয়ংক্রিয়ভাবে জমা হবে')
            ]
            : (cfg.mode === 'challenge')
                ? [this.t(`${cfg.questions.length} MCQ questions`,`${cfg.questions.length}টি MCQ প্রশ্ন`), this.t(`Time limit: ${cfg.durationMins} minutes`,`সময়: ${cfg.durationMins} মিনিট`), this.t('+1 for correct, −0.25 for wrong, 0 for skipped','সঠিক +১, ভুল −০.২৫, স্কিপ ০'), this.t('Leaving the exam requires submitting it first','পরীক্ষা থেকে বের হতে হলে আগে পরীক্ষা জমা দিতে হবে'), this.t('Time ending submits automatically','সময় শেষ হলে পরীক্ষা স্বয়ংক্রিয়ভাবে জমা হবে')]
                : [this.t(`${cfg.questions.length} questions` ,`${cfg.questions.length}টি প্রশ্ন`), this.t(`Time limit: ${cfg.durationMins} minutes`,`সময়: ${cfg.durationMins} মিনিট`), this.t('+1 for correct, −0.25 for wrong, 0 for skipped','সঠিক +১, ভুল −০.২৫, স্কিপ ০'), this.t('You cannot leave without submitting the exam','জমা না দিয়ে পরীক্ষা থেকে বের হওয়া যাবে না'), this.t('Time ending submits automatically','সময় শেষ হলে পরীক্ষা স্বয়ংক্রিয়ভাবে জমা হবে')];
        document.getElementById('exam-intro-rules').innerHTML = rules.map(x => `<li>• ${this.escapeHtml(x)}</li>`).join('');
        document.getElementById('exam-intro-stats').innerHTML = [
            [this.t('Questions','প্রশ্ন'), cfg.questions.length], [this.t('Time','সময়'), `${cfg.durationMins} min`], [this.t('Marks','নম্বর'), cfg.questions.length], [this.t('Negative','নেগেটিভ'), '0.25']
        ].map(([a,b])=>`<div class="rounded-2xl bg-gray-50 dark:bg-gray-700/50 p-4"><div class="text-[11px] uppercase text-gray-500">${a}</div><div class="text-lg font-extrabold text-gray-900 dark:text-white mt-1">${b}</div></div>`).join('');
    }

    beginPreparedExam() {
        if (!this.requireRegisteredAccess('exam')) return;
        if (!this.preparedExam) return;
        const cfg = this.preparedExam;
        const questionCount = Array.isArray(cfg.questions) ? cfg.questions.length : 0;
        if (!questionCount) {
            this.showDataError('পরীক্ষা শুরু করার জন্য কোনো প্রশ্ন পাওয়া যায়নি।');
            return;
        }
        // Recalculate model/previous-year duration from the actual prepared question set,
        // so stale setup state cannot shorten or extend the exam unexpectedly.
        const durationMins = (cfg.mode === 'model' || cfg.mode === 'previousQuiz')
            ? Math.max(1, Math.round(questionCount * 0.6))
            : Math.max(1, Number(cfg.durationMins) || Math.round(questionCount * 0.5) || 1);
        cfg.durationMins = durationMins;
        const now = Date.now();
        this.examState = { questions: cfg.questions, userAnswers: new Array(cfg.questions.length).fill(null), markedForReview: new Array(cfg.questions.length).fill(false), currentIndex: 0, durationMins, timerSeconds: durationMins * 60, timerInterval: null, timeUsedSeconds: 0, submitted: false, startedAt: now, deadlineAt: now + durationMins * 60000, mode: cfg.mode, year: cfg.year, subject: cfg.subject };
        this.examActive = true;
        this.markQuestionsSeen(cfg.questions);
        this.renderQuestion(); this.renderPalette(); this.showView('exam'); this.startTimer();
    }

    startTimer() {
        const state = this.examState;
        if (!state || state.submitted || !this.examActive) return;
        if (state.timerInterval) clearInterval(state.timerInterval);
        // Validate the new exam deadline; a stale or already-expired deadline must not instantly submit.
        const totalSeconds = Math.max(1, Math.round(Number(state.durationMins) * 60 || Number(state.timerSeconds) || 1));
        const now = Date.now();
        const startedAt = Number(state.startedAt);
        const deadlineAt = Number(state.deadlineAt);
        const expectedDeadline = startedAt + totalSeconds * 1000;
        const validDeadline = Number.isFinite(startedAt) && startedAt > 0 &&
            Number.isFinite(deadlineAt) && deadlineAt > now &&
            deadlineAt > startedAt && Math.abs(deadlineAt - expectedDeadline) <= 5000;
        if (!validDeadline) {
            state.startedAt = now;
            state.deadlineAt = now + totalSeconds * 1000;
            state.timeUsedSeconds = 0;
        }
        let timeoutSubmitted = false;
        const tick = () => {
            if (this.examState !== state || state.submitted || !this.examActive) {
                if (state.timerInterval) clearInterval(state.timerInterval);
                state.timerInterval = null;
                return;
            }
            const remaining = Math.max(0, state.deadlineAt - Date.now());
            state.timerSeconds = Math.ceil(remaining / 1000);
            state.timeUsedSeconds = Math.max(0, Math.min(state.deadlineAt - state.startedAt, Date.now() - state.startedAt) / 1000);
            const mins = Math.floor(state.timerSeconds / 60), secs = state.timerSeconds % 60;
            const el = document.getElementById('exam-timer');
            if (el) el.innerText = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
            if (state.timerSeconds <= 0 && !timeoutSubmitted) {
                timeoutSubmitted = true;
                if (state.timerInterval) clearInterval(state.timerInterval);
                state.timerInterval = null;
                this.submitExam(true);
            }
        };
        tick();
        if (!timeoutSubmitted && !state.submitted && this.examState === state) state.timerInterval = setInterval(tick, 250);
    }

    renderQuestion() {
        const idx = this.examState.currentIndex;
        const q = this.examState.questions[idx];

        const progressText = document.getElementById('exam-progress-text');
        progressText.innerText = `${this.t('Question','প্রশ্ন')}: ${idx + 1} / ${this.examState.questions.length}`;
        // A decorative progress indicator; the exam state and timer remain authoritative.
        let progressTrack = document.getElementById('exam-progress-indicator');
        if (!progressTrack) {
            progressTrack = document.createElement('div');
            progressTrack.id = 'exam-progress-indicator';
            progressTrack.className = 'exam-progress-track';
            progressTrack.setAttribute('role', 'progressbar');
            progressTrack.setAttribute('aria-label', 'Exam question progress');
            progressTrack.setAttribute('aria-valuemin', '0');
            progressTrack.setAttribute('aria-valuemax', String(this.examState.questions.length));
            progressText.closest('#view-exam')?.querySelector('.exam-progress-track')?.remove();
            document.getElementById('q-text')?.before(progressTrack);
        }
        const progressPercent = Math.round(((idx + 1) / Math.max(1, this.examState.questions.length)) * 100);
        progressTrack.setAttribute('aria-valuenow', String(idx + 1));
        progressTrack.setAttribute('aria-valuemax', String(this.examState.questions.length));
        progressTrack.innerHTML = '<span></span>';
        progressTrack.querySelector('span').style.width = progressPercent + '%';

        document.getElementById('q-subject').innerText = this.localizedSubject(q.subject);
        const sourceText = String(q.source || '');
        const suppliedYear = String(q.year || (sourceText.match(/20\d{2}[-–]20\d{2}/) || [])[0] || '').trim();
        document.getElementById('q-source').innerText = /user[\s_-]*provided/i.test(sourceText) && suppliedYear
            ? `Medical Exam-${suppliedYear}`
            : (q.year ? `${this.localizedSource(q.source)} • ${q.year}` : this.localizedSource(q.source));
        document.getElementById('q-difficulty').classList.add('hidden');
        const questionText = document.getElementById('q-text');
        questionText.innerText = `${idx + 1}. ${this.getLocalizedQuestionText(q)}`;
        questionText.classList.remove('question-enter');
        void questionText.offsetWidth;
        questionText.classList.add('question-enter');

        const optionsContainer = document.getElementById('q-options');
        optionsContainer.innerHTML = '';
        optionsContainer.classList.remove('question-enter');
        void optionsContainer.offsetWidth;
        optionsContainer.classList.add('question-enter');

        const optionLabels = ['A', 'B', 'C', 'D'];
        q.options.forEach((optText, optIdx) => {
            const isSelected = this.examState.userAnswers[idx] === optIdx;
            const btn = document.createElement('button');
            btn.className = `w-full text-right p-4 rounded-2xl border transition flex items-center justify-between ${
                isSelected 
                    ? 'border-medical-600 bg-medical-50 dark:bg-medical-900/40 text-medical-800 dark:text-medical-200 font-bold' 
                    : 'border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-800 dark:text-gray-200'
            }`;
            btn.onclick = () => this.selectOption(optIdx);

            btn.innerHTML = `
                <div class="flex items-center space-x-3 space-x-reverse">
                    <span class="w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold ${
                        isSelected ? 'bg-medical-600 text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300'
                    }">${optionLabels[optIdx]}</span>
                    <span class="text-sm sm:text-base" data-option-index="${optIdx}">${this.escapeHtml(this.getLocalizedOption(q,optIdx))}</span>
                </div>
            `;
            optionsContainer.appendChild(btn);
        });

        const reviewBtn = document.getElementById('btn-mark-review');
        if (this.examState.markedForReview[idx]) {
            reviewBtn.className = "px-3 py-2 rounded-xl bg-amber-500 text-white font-semibold text-xs transition flex items-center";
        } else {
            reviewBtn.className = "px-3 py-2 rounded-xl border border-amber-400 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 font-semibold text-xs transition flex items-center";
        }

        document.getElementById('btn-prev-q').disabled = idx === 0;
        const nextBtn = document.getElementById('btn-next-q');
        if (nextBtn) {
            const isLast = idx === this.examState.questions.length - 1;
            nextBtn.disabled = false;
            nextBtn.textContent = isLast ? this.t('Submit','সাবমিট') : this.t('Next','পরবর্তী');
            nextBtn.setAttribute('aria-label', isLast ? 'Submit exam' : 'Next question');
        }
    }

    renderPalette() {
        const paletteGrid = document.getElementById('q-palette-grid');
        paletteGrid.innerHTML = '';

        this.examState.questions.forEach((_, idx) => {
            const btn = document.createElement('button');
            const isCurrent = idx === this.examState.currentIndex;
            const isAnswered = this.examState.userAnswers[idx] !== null;
            const isMarked = this.examState.markedForReview[idx];

            let bgClass = "bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300";
            if (isMarked) bgClass = "bg-amber-400 text-white font-bold";
            else if (isAnswered) bgClass = "bg-emerald-500 text-white font-bold";

            let borderClass = isCurrent ? "ring-2 ring-medical-600 ring-offset-2" : "";

            btn.className = `h-9 w-9 rounded-xl text-xs font-bold flex items-center justify-center transition ${bgClass} ${borderClass}`;
            btn.innerText = idx + 1;
            btn.onclick = () => {
                this.examState.currentIndex = idx;
                this.renderQuestion();
                this.renderPalette();
            };
            paletteGrid.appendChild(btn);
        });
    }

    selectOption(optIdx) {
        const state = this.examState;
        if (!this.examActive || !state || state.submitted || !Array.isArray(state.questions)) return;
        const idx = state.currentIndex;
        const question = state.questions[idx];
        if (!question || !Array.isArray(question.options) || !Number.isInteger(optIdx) || optIdx < 0 || optIdx >= question.options.length) return;
        // One answer per question for the entire attempt: no multi-select and no unselect.
        if (state.userAnswers[idx] !== null && state.userAnswers[idx] !== undefined) return;
        state.userAnswers[idx] = optIdx;
        // Progress/trophy bookkeeping must never prevent the selected answer from rendering.
        try { this.markQuestionPracticed(question); } catch (error) { console.error('[Exam] Could not save practiced-question progress:', error); }
        try { this.markQuestionCoveredIfCorrect(question, optIdx); } catch (error) { console.error('[Exam] Could not save coverage progress:', error); }
        try { this.renderQuestion(); } catch (error) { console.error('[Exam] Could not render selected answer:', error); }
        try { this.renderPalette(); } catch (error) { console.error('[Exam] Could not render question palette:', error); }
    }

    clearOptionSelection() {
        return;
    }

    toggleMarkReview() {
        const idx = this.examState.currentIndex;
        this.examState.markedForReview[idx] = !this.examState.markedForReview[idx];
        this.renderQuestion();
        this.renderPalette();
    }

    prevQuestion() {
        if (this.examState.currentIndex > 0) {
            this.examState.currentIndex--;
            this.renderQuestion();
            this.renderPalette();
        }
    }

    nextQuestion() {
        if (this.examState.currentIndex < this.examState.questions.length - 1) {
            this.examState.currentIndex++;
            this.renderQuestion();
            this.renderPalette();
        } else {
            this.confirmSubmitExam('manual');
        }
    }

    confirmSubmitExam(reason = 'manual') {
        const msg = reason === 'navigation'
            ? this.t('You must submit the exam before leaving. Submit now?','পরীক্ষা থেকে বের হওয়ার আগে আপনাকে পরীক্ষা জমা দিতে হবে। এখনই জমা দেবেন?')
            : this.t('Are you sure you want to submit the exam? You cannot continue this attempt after submission.','আপনি কি নিশ্চিত যে পরীক্ষা জমা দিতে চান? জমা দেওয়ার পর এই attempt-এ আর ফিরতে পারবেন না।');
        if (confirm(msg)) this.submitExam(false);
    }

    submitExam(autoSubmitted = false) {
        const state = this.examState;
        if (!state || state.submitted || !Array.isArray(state.questions)) return;
        // Lock submission immediately so timer/manual clicks cannot submit twice.
        state.submitted = true;
        if (state.timerInterval) { clearInterval(state.timerInterval); state.timerInterval = null; }

        const questions = state.questions;
        const answers = Array.isArray(state.userAnswers) ? state.userAnswers : [];
        let correctCount = 0, wrongCount = 0, skippedCount = 0;
        let currentCorrectStreak = 0, maxCorrectStreak = 0;
        questions.forEach((q, idx) => {
            const answer = answers[idx];
            const correct = Number.isInteger(q?.answer) ? q.answer
                : Number.isInteger(q?.correctAnswer) ? q.correctAnswer
                : 'ABCD'.indexOf(String(q?.correctAnswer || '').toUpperCase());
            if (answer === null || answer === undefined) {
                skippedCount++;
                currentCorrectStreak = 0;
            } else if (answer === correct) {
                correctCount++;
                currentCorrectStreak++;
                maxCorrectStreak = Math.max(maxCorrectStreak, currentCorrectStreak);
            } else {
                wrongCount++;
                currentCorrectStreak = 0;
            }
        });

        const negativeMarks = wrongCount * 0.25;
        const totalQuestions = questions.length;
        const totalScore = Math.max(0, correctCount - negativeMarks);
        const accuracy = (correctCount + wrongCount) > 0
            ? ((correctCount / (correctCount + wrongCount)) * 100).toFixed(1) : '0.0';
        const setResultText = (id, value) => {
            const element = document.getElementById(id);
            if (element) element.innerText = String(value);
        };
        setResultText('res-score-main', totalScore.toFixed(2) + ' / ' + totalQuestions);
        setResultText('res-percentage', (totalQuestions ? (totalScore / totalQuestions * 100) : 0).toFixed(1) + '%');
        setResultText('res-accuracy', accuracy + '%');
        setResultText('res-correct', correctCount);
        setResultText('res-wrong', wrongCount);
        setResultText('res-skipped', skippedCount);
        setResultText('res-negative', '-' + negativeMarks.toFixed(2));

        const usedSeconds = Math.max(0, Math.round(Number(state.timeUsedSeconds) || 0));
        const minsUsed = Math.floor(usedSeconds / 60);
        const secsUsed = usedSeconds % 60;
        setResultText('res-time-used', minsUsed + ':' + String(secsUsed).padStart(2, '0'));

        // Every submitted exam awards Rank API points, regardless of exam mode.
        const quizPoints = Math.max(0, correctCount * 4 - wrongCount);
        // Persist the result independently from non-critical progress/leaderboard updates.
        try {
            this.saveExamAttempt({
                attemptId: String(state.startedAt || Date.now()),
                date: new Date(Number(state.startedAt) || Date.now()).toISOString(),
                startedAt: Number(state.startedAt) || Date.now(),
                mode: state.mode === 'practice' ? 'practice' : (this.setup?.mode || state.mode || 'model'),
                subject: document.getElementById('setup-subject')?.value || state.subject || 'all',
                year: document.getElementById('setup-year')?.value || state.year || 'all',
                score: totalScore.toFixed(2),
                total: totalQuestions,
                accuracy: accuracy + '%',
                timeUsed: minsUsed + ':' + String(secsUsed).padStart(2, '0'),
                quizPoints,
                modeLabel: state.mode,
                correctCount,
                wrongCount,
                skippedCount,
                reviewData: {
                    questions: questions.map(q => ({
                        ...q,
                        options: Array.isArray(q?.options) ? q.options.slice() : []
                    })),
                    userAnswers: answers.map(answer => answer === null || answer === undefined ? null : Number(answer)),
                    correctCount,
                    wrongCount,
                    skippedCount
                }
            });
        } catch (error) {
            console.error('[Exam] Result calculated, but saving exam history failed:', error);
        }
        // The result page shows XP/RP confirmed by the dedicated Medical API.
        const attemptId = String(state.startedAt || Date.now());
        const rewardPanel = document.getElementById('exam-reward-summary');
        if (rewardPanel) rewardPanel.dataset.attemptId = attemptId;
        if (typeof window.updateExamRewardDisplay === 'function') {
            window.updateExamRewardDisplay({ attemptId, pending: true, message: 'XP, RP ও PB হিসাব করে আনা হচ্ছে…' });
        }
        try {
            Promise.resolve(this.recordLeaderboardResult({
                correctCount, wrongCount, totalQuestions, quizPoints, score: totalScore,
                examMode: state.mode === 'practice' ? 'practice' : (this.setup?.mode || state.mode || 'Exam'),
                subject: document.getElementById('setup-subject')?.value || state.subject || 'all',
                year: document.getElementById('setup-year')?.value || state.year || 'all',
                timeUsed: minsUsed + ':' + String(secsUsed).padStart(2, '0'),
                accuracy, attemptId, maxCombo: maxCorrectStreak,
                questionIds: questions.filter((question, index) => question?.id != null && answers[index] !== null && answers[index] !== undefined).map(question => String(question.id))
            })).then(reward => {
                if (typeof window.updateExamRewardDisplay === 'function') {
                    window.updateExamRewardDisplay(reward || { attemptId, pending: true, message: 'Reward sync-এর অপেক্ষায় আছে।' });
                }
                // Refresh server-backed attempt history after the reward API finishes.
                if (window.app) {
                    window.app.__serverProgressFetchedAt = 0;
                    window.app.loadProgressStats();
                }
            }).catch(error => {
                console.error('[Exam] Could not update global reward after submission:', error);
                if (typeof window.updateExamRewardDisplay === 'function') {
                    window.updateExamRewardDisplay({ attemptId, pending: true, message: 'API-তে সংযোগ হয়নি; reward sync retry হবে।' });
                }
            });
        } catch (error) {
            console.error('[Exam] Could not update global reward after submission:', error);
            if (typeof window.updateExamRewardDisplay === 'function') {
                window.updateExamRewardDisplay({ attemptId, pending: true, message: 'Reward sync-এর অপেক্ষায় আছে।' });
            }
        }

        // Always leave the exam state locked and attempt to show the result, even if an
        // optional history/progress/leaderboard integration throws.
        this.examActive = false;
        this.preparedExam = null;
        try { history.replaceState({ app: true }, '', window.location.pathname + window.location.search); }
        catch (error) { console.warn('[Exam] Could not clean the exam URL:', error); }
        try { this.showView('result', true); }
        catch (error) {
            console.error('[Exam] Result view navigation failed:', error);
            document.querySelectorAll('main .view-section').forEach(section => {
                const visible = section.id === 'view-result';
                section.classList.toggle('hidden', !visible);
                section.setAttribute('aria-hidden', visible ? 'false' : 'true');
            });
        }
    }

    showReviewAnswersView(reviewData = null) {
        const container = document.getElementById('review-list-container');
        if (!container) {
            console.error('[Answer Review] review-list-container is missing from the page.');
            return;
        }
        container.replaceChildren();

        // Explicit saved-attempt data wins. For a just-submitted exam, use the
        // immutable submission snapshot before mutable UI/progress state.
        // Prefer the explicitly selected snapshot, then the immutable just-submitted
        // snapshot, current exam state, and finally the newest locally saved review.
        // A background progress refresh can replace examState between submission and
        // opening this view, so an empty current state must never mask a valid snapshot.
        let recentSavedReview = null;
        try {
            const history = JSON.parse(localStorage.getItem(this.getHistoryKey()) || '[]');
            if (Array.isArray(history)) {
                recentSavedReview = history.find(item =>
                    item?.reviewData &&
                    Array.isArray(item.reviewData.questions) &&
                    item.reviewData.questions.length > 0 &&
                    Array.isArray(item.reviewData.userAnswers)
                )?.reviewData || null;
            }
        } catch (historyError) {
            console.warn('[Answer Review] Could not read saved review history:', historyError);
        }
        const candidates = [
            reviewData,
            this.__lastSubmittedReviewData,
            this.examState,
            recentSavedReview
        ];
        const source = candidates.find(candidate =>
            candidate &&
            Array.isArray(candidate.questions) &&
            candidate.questions.length > 0 &&
            Array.isArray(candidate.userAnswers)
        ) || {};
        const reviewQuestions = Array.isArray(source.questions) ? source.questions : [];
        const reviewAnswers = Array.isArray(source.userAnswers) ? source.userAnswers : [];
        if (!reviewQuestions.length) {
            container.innerHTML = '<div class="rounded-2xl border border-amber-300 bg-amber-50 p-5 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">এই পরীক্ষার প্রশ্নগুলোর Review data পাওয়া যায়নি। নতুন পরীক্ষা শেষ হলে Review data সংরক্ষণ করা হবে।</div>';
            this.showView('review');
            this.setupAnswerReviewFilters();
            return;
        }

        const optionLabels = ['A', 'B', 'C', 'D'];
        let renderedCards = 0;

        reviewQuestions.forEach((q, idx) => {
            const card = document.createElement('div');
            card.setAttribute('role', 'article');
            card.className = "answer-review-card bg-white dark:bg-gray-800 p-6 rounded-2xl border border-gray-200 dark:border-gray-700 space-y-4 shadow-sm";
            card.style.cssText = 'display:block; visibility:visible; opacity:1; width:100%; min-width:0; color:var(--text-primary, #e5e7eb);';
            const rawUserAnswer = reviewAnswers[idx] ?? null;
            const userAns = rawUserAnswer === null || rawUserAnswer === undefined || rawUserAnswer === ''
                ? null
                : (Number.isInteger(rawUserAnswer) ? rawUserAnswer
                    : (Number.isInteger(Number(rawUserAnswer)) && String(rawUserAnswer).trim() !== ''
                        ? Number(rawUserAnswer)
                        : ['A', 'B', 'C', 'D'].indexOf(String(rawUserAnswer).trim().toUpperCase())));
            const answerValue = q?.answer ?? q?.correctAnswer ?? q?.correct_answer ?? q?.correctOption;
            const answerText = String(answerValue ?? '').trim().toUpperCase();
            const correctIndex = Number.isInteger(answerValue)
                ? answerValue
                : (answerText !== '' && Number.isInteger(Number(answerText))
                    ? Number(answerText)
                    : ['A', 'B', 'C', 'D'].indexOf(answerText));
            const isCorrect = userAns !== null && userAns === correctIndex;
            const isSkipped = userAns === null;
            card.dataset.reviewStatus = isSkipped ? 'skipped' : (isCorrect ? 'correct' : 'wrong');
            card.dataset.reviewAnswered = isSkipped ? 'false' : 'true';

            try {
                const statusBadge = isSkipped
                    ? '<span class="px-3 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300">উত্তর দেওয়া হয়নি</span>'
                    : isCorrect
                        ? '<span class="px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300">সঠিক</span>'
                        : '<span class="px-3 py-1 rounded-full text-xs font-bold bg-red-100 text-red-700 dark:bg-red-900/50 dark:text-red-300">ভুল উত্তর</span>';

                const reviewOptions = Array.isArray(q?.options)
                    ? q.options
                    : optionLabels.map(letter => q?.options?.[letter] ?? '');
                const optionsHTML = reviewOptions.map((opt, optIdx) => {
                    let optStyle = "bg-gray-50 dark:bg-gray-700/50 border-gray-200 dark:border-gray-600";
                    if (optIdx === correctIndex) {
                        optStyle = "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-800 dark:text-emerald-300 font-bold";
                    } else if (optIdx === userAns && !isCorrect) {
                        optStyle = "bg-red-50 dark:bg-red-950/40 border-red-500 text-red-800 dark:text-red-300 font-bold";
                    }
                    return `<div class="p-3 rounded-xl border text-sm flex items-center justify-between ${optStyle}">
                        <span>${optionLabels[optIdx] || ''}. ${this.escapeHtml(opt)}</span>
                        ${optIdx === correctIndex ? '<i class="fa-solid fa-check text-emerald-600"></i>' : ''}
                        ${optIdx === userAns && !isCorrect ? '<i class="fa-solid fa-xmark text-red-600"></i>' : ''}
                    </div>`;
                }).join('');

                let optionAnalysis = '';
                try { optionAnalysis = this.getQuestionOptionAnalysisHTML(q) || ''; }
                catch (analysisError) { console.warn('[Answer Review] Option analysis unavailable for question', idx + 1, analysisError); }
                card.innerHTML = `
                    <div class="flex justify-between items-center">
                        <span class="text-xs font-bold text-medical-600 uppercase">${this.escapeHtml(this.localizedSubject(q?.subject || ''))}</span>
                        ${statusBadge}
                    </div>
                    <h4 class="font-bold text-gray-900 dark:text-white text-base">${idx + 1}. ${this.escapeHtml(q?.question || 'প্রশ্নের লেখা পাওয়া যায়নি।')}</h4>
                    <div class="space-y-2">${optionsHTML}</div>
                    ${optionAnalysis || `<div class="p-3 bg-medical-50 dark:bg-medical-900/30 rounded-xl text-xs text-medical-800 dark:text-medical-300 border border-medical-100 dark:border-medical-800">
                        <strong>${this.t('Explanation:','ব্যাখ্যা:')}</strong> ${this.escapeHtml(q?.explanation_bn || q?.explanation_en || q?.explanation || 'এই প্রশ্নের কোনো ব্যাখ্যা দেওয়া হয়নি।')}
                    </div>`}
                `;
            } catch (renderError) {
                console.error('[Answer Review] Question card rendering failed:', idx + 1, renderError);
                card.innerHTML = `<h4 class="font-bold text-gray-900 dark:text-white">${idx + 1}. ${this.escapeHtml(q?.question || 'প্রশ্নের লেখা পাওয়া যায়নি।')}</h4>
                    <p class="text-sm text-amber-700 dark:text-amber-300">এই প্রশ্নের পূর্ণ বিশ্লেষণ দেখাতে সমস্যা হয়েছে; পরের প্রশ্নগুলো দেখানো হচ্ছে।</p>`;
            }
            container.appendChild(card);
            renderedCards += 1;
        });

        if (!renderedCards) {
            container.innerHTML = '<div class="rounded-2xl border border-amber-300 bg-amber-50 p-5 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">Review data পাওয়া গেছে, কিন্তু প্রদর্শনযোগ্য প্রশ্ন নেই।</div>';
        }
        this.showView('review');
        this.setupAnswerReviewFilters();
    }

    openSavedExamReview(attemptId) {
        const normalizeId = value => String(value ?? '').split('-').pop();
        const localHistory = JSON.parse(localStorage.getItem(this.getHistoryKey()) || '[]');
        const identity = this.getLocalIdentityKey();
        const currentServerHistory = identity !== 'guest-pending' && this.__serverProgressOwner === identity &&
            Array.isArray(this.serverExamHistory) ? this.serverExamHistory : [];
        const allHistory = [...localHistory, ...currentServerHistory];
        const saved = allHistory.find(item => item && item.reviewData &&
            (String(item.attemptId) === String(attemptId) ||
             normalizeId(item.attemptId) === normalizeId(attemptId)));
        if (!saved || !Array.isArray(saved.reviewData.questions) || !Array.isArray(saved.reviewData.userAnswers)) {
            alert('এই attempt-এর Answer Review data আগে সংরক্ষিত হয়নি, তাই প্রশ্ন ও উত্তর দেখানো যাচ্ছে না। নতুন attempt-এ Answer Review সংরক্ষিত থাকবে।');
            return;
        }
        this.__savedReviewReturnState = {
            examState: this.examState,
            examActive: this.examActive,
            preparedExam: this.preparedExam
        };
        this.examState = {
            questions: saved.reviewData.questions,
            userAnswers: saved.reviewData.userAnswers,
            markedForReview: [],
            currentIndex: 0,
            timerSeconds: 0,
            timerInterval: null,
            timeUsedSeconds: 0,
            submitted: true,
            mode: saved.mode || 'saved-review'
        };
        this.examActive = false;
        this.preparedExam = null;
        this.showReviewAnswersView(saved.reviewData);
    }

    returnFromAnswerReview() {
        if (this.__savedReviewReturnState) {
            const previous = this.__savedReviewReturnState;
            this.examState = previous.examState;
            this.examActive = previous.examActive;
            this.preparedExam = previous.preparedExam;
            this.__savedReviewReturnState = null;
            this.showView('profile', true);
            return;
        }
        this.showView('result', true);
    }

    setupAnswerReviewFilters() {
        const controls = document.getElementById('answer-review-filters');
        const container = document.getElementById('review-list-container');
        if (!controls || !container) return;
        const cards = Array.from(container.children).filter(card => card.dataset.reviewStatus);

        // Every newly opened Answer Review starts with the complete question list.
        // Do not carry a previous attempt's Correct/Wrong/Skipped selection forward:
        // that stale selection can make every card appear to have disappeared.
        controls.querySelectorAll('[data-review-filter]').forEach(button => {
            const active = button.dataset.reviewFilter === 'all';
            button.classList.toggle('active', active);
            button.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        cards.forEach(card => {
            card.hidden = false;
            card.removeAttribute('hidden');
            card.classList.remove('hidden');
        });

        const counts = {
            all: cards.length,
            answered: cards.filter(card => card.dataset.reviewAnswered === 'true').length,
            correct: cards.filter(card => card.dataset.reviewStatus === 'correct').length,
            wrong: cards.filter(card => card.dataset.reviewStatus === 'wrong').length,
            skipped: cards.filter(card => card.dataset.reviewStatus === 'skipped').length
        };
        Object.entries(counts).forEach(([key, count]) => {
            const badge = controls.querySelector('[data-filter-count="' + key + '"]');
            if (badge) badge.textContent = count;
        });
        if (controls.dataset.bound !== 'true') {
            controls.addEventListener('click', event => {
                const button = event.target.closest('[data-review-filter]');
                if (!button) return;
                const filter = button.dataset.reviewFilter;
                controls.querySelectorAll('[data-review-filter]').forEach(item => {
                    const active = item === button;
                    item.classList.toggle('active', active);
                    item.setAttribute('aria-pressed', active ? 'true' : 'false');
                });
                Array.from(container.children).forEach(card => {
                    if (!card.dataset.reviewStatus) return;
                    const status = card.dataset.reviewStatus;
                    const answered = card.dataset.reviewAnswered === 'true';
                    card.hidden = !(filter === 'all' || (filter === 'answered' && answered) ||
                        (filter === 'correct' && status === 'correct') ||
                        (filter === 'wrong' && status === 'wrong') || (filter === 'skipped' && status === 'skipped'));
                });
            });
            controls.dataset.bound = 'true';
        }
        const active = controls.querySelector('[data-review-filter].active');
        const filter = active ? active.dataset.reviewFilter : 'all';
        cards.forEach(card => {
            const status = card.dataset.reviewStatus;
            const answered = card.dataset.reviewAnswered === 'true';
            card.hidden = !(filter === 'all' || (filter === 'answered' && answered) ||
                (filter === 'correct' && status === 'correct') ||
                (filter === 'wrong' && status === 'wrong') || (filter === 'skipped' && status === 'skipped'));
        });
    }

    saveExamAttempt(attempt) {
        // Keep an in-memory copy of the just-submitted review snapshot. Optional
        // progress refreshes may replace examState before the user opens Answer Review.
        if (attempt?.reviewData && Array.isArray(attempt.reviewData.questions) &&
            Array.isArray(attempt.reviewData.userAnswers)) {
            this.__lastSubmittedReviewData = {
                questions: attempt.reviewData.questions.map(question => ({
                    ...question,
                    options: Array.isArray(question?.options) ? question.options.slice() : (question?.options && typeof question.options === 'object' ? { ...question.options } : [])
                })),
                userAnswers: attempt.reviewData.userAnswers.slice()
            };
        }
        let history = JSON.parse(localStorage.getItem(this.getHistoryKey()) || '[]');
        history.unshift(attempt);
        // Keep full answer-review snapshots for the 20 most recent local attempts;
        // older summary rows remain available without risking localStorage exhaustion.
        history.forEach((item, index) => {
            if (index >= 20 && item && item.reviewData) delete item.reviewData;
        });
        localStorage.setItem(this.getHistoryKey(), JSON.stringify(history));
        // Persist every actually answered question ID independently of the 20-attempt
        // review snapshot limit, so unique-question stats survive old review pruning.
        try {
            const practiced = this.getPracticedQuestionIds();
            const questions = Array.isArray(attempt?.reviewData?.questions) ? attempt.reviewData.questions : [];
            const answers = Array.isArray(attempt?.reviewData?.userAnswers) ? attempt.reviewData.userAnswers : [];
            questions.forEach((question, index) => {
                if (question?.id != null && answers[index] !== null && answers[index] !== undefined) practiced.add(String(question.id));
            });
            localStorage.setItem(this.getPracticedQuestionKey(), JSON.stringify([...practiced]));
        } catch (error) { console.warn('[Progress] Could not persist practiced question IDs:', error); }
        this.loadProgressStats();
    }

    loadProgressStats(options = {}) {
        const localHistory = JSON.parse(localStorage.getItem(this.getHistoryKey()) || '[]');
        let hasGuestServerSession = false;
        try {
            hasGuestServerSession = !!localStorage.getItem('med_sheet_guest_token_v1') &&
                !localStorage.getItem('med_guest_session_expired_v1');
        } catch (_) {}
        const identity = this.getLocalIdentityKey();
        const hasServerIdentity = identity !== 'guest-pending' && Boolean(this.authUser || hasGuestServerSession);
        const hasCurrentServerHistory = hasServerIdentity && this.__serverProgressOwner === identity &&
            Array.isArray(this.serverExamHistory);
        const localByAttemptId = new Map(localHistory.filter(item => item && item.attemptId).map(item => [String(item.attemptId), item]));
        const normalizeAttemptId = value => String(value ?? '').split('-').pop();
        const historySource = hasCurrentServerHistory ? this.serverExamHistory : localHistory;
        const historyById = new Map();
        historySource.forEach(item => {
            if (!item) return;
            const local = item.attemptId
                ? localByAttemptId.get(String(item.attemptId)) || localByAttemptId.get(normalizeAttemptId(item.attemptId))
                : null;
            const merged = local?.reviewData
                ? { ...item, reviewData: local.reviewData, correctCount: local.correctCount, wrongCount: local.wrongCount, skippedCount: local.skippedCount }
                : item;
            const key = item.attemptId ? normalizeAttemptId(item.attemptId) : JSON.stringify([item.date, item.mode, item.score, item.total, item.timeUsed]);
            const existing = historyById.get(key);
            // Keep one row per exam attempt; prefer the copy that has its local answer snapshot.
            if (!existing || (!existing.reviewData && merged.reviewData)) historyById.set(key, merged);
        });
        const history = Array.from(historyById.values()).sort((a, b) =>
            Number(normalizeAttemptId(b.attemptId)) - Number(normalizeAttemptId(a.attemptId))
        );
        const answered=this.getAnsweredQuestionIds();
        const practiced=this.getPracticedQuestionIds();
        answered.forEach(id => practiced.add(String(id)));
        // Server history carries question IDs for cross-device unique-question stats.
        // Local review snapshots backfill attempts made before that field was deployed.
        history.forEach(attempt => {
            const serverIds = Array.isArray(attempt?.questionIds) ? attempt.questionIds : [];
            serverIds.forEach(id => { if (id != null && String(id)) practiced.add(String(id)); });
            const questions = Array.isArray(attempt?.reviewData?.questions) ? attempt.reviewData.questions : [];
            const answers = Array.isArray(attempt?.reviewData?.userAnswers) ? attempt.reviewData.userAnswers : [];
            questions.forEach((question, index) => {
                if (question?.id != null && answers[index] !== null && answers[index] !== undefined) practiced.add(String(question.id));
            });
        });
        try { localStorage.setItem(this.getPracticedQuestionKey(), JSON.stringify([...practiced])); } catch (_) {}
        const total=this.questionBank.length||520;
        const attempts=history.length;
        const best=attempts?Math.max(...history.map(h=>parseFloat(h.score)||0)):0;
        // Weight each attempt by its answered-question count for a true account-wide accuracy.
        const avgAcc=calculateAggregateAccuracy(history);
        const avgScore=attempts?(history.reduce((a,h)=>a+(parseFloat(h.score)||0),0)/attempts):0;
        const set=(id,val)=>{const el=document.getElementById(id);if(el)el.innerText=val;};
        // An empty local cache is not proof that an account has zero activity.
        const progressVerified = !hasServerIdentity || hasCurrentServerHistory;
        const metric = value => progressVerified ? value : '—';
        const accuracyText = avgAcc.toFixed(1) + '%';
        set('dash-total-exams',metric(attempts)); set('prog-total-attempts',metric(attempts)); set('dash-best-score',metric(best.toFixed(2))); set('prog-best-score',metric(best.toFixed(2))); set('dash-avg-accuracy',metric(accuracyText)); set('prog-avg-accuracy',metric(accuracyText)); set('prog-avg-score',metric(avgScore.toFixed(2)));
        const isGoogleLogin=!!(this.authUser?.providerData||[]).some(provider=>provider?.providerId==='google.com');
        const profileAccountType=String(this.profile?.accountType||'').toUpperCase();
        const isRegisteredProfile=!!(this.authUser&&(profileAccountType==='REGISTERED'||!this.authUser.isAnonymous));
        const profileName=isRegisteredProfile?String(
            isGoogleLogin
                ? (this.authUser.displayName||this.authUser.email?.split('@')[0]||'Student')
                : (this.profile?.name||this.authUser.displayName||this.authUser.email?.split('@')[0]||'Student')
        ).replace(/\\s+/g,' ').trim():'';
        const profileNameElement=document.getElementById('profile-name');
        if(profileNameElement){
            profileNameElement.classList.toggle('hidden',!isRegisteredProfile);
            if(isRegisteredProfile){
                const hasGoldName=this.authUser&&(this.profile?.isGoldName===true||this.profile?.isAdmin===true);
                const showGoldName=this.profile?.isAdmin===true||this.profile?.showGoldName!==false;
                profileNameElement.innerHTML=hasGoldName&&showGoldName&&window.MedPremiumName&&typeof window.MedPremiumName.html==='function'
                    ? window.MedPremiumName.html(profileName,true)
                    : String(profileName).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
            } else {
                profileNameElement.textContent='';
            }
        }
        const profileLoginTarget=document.querySelector('#view-profile .auth-btn-target');
        if(profileLoginTarget) profileLoginTarget.classList.toggle('hidden',isRegisteredProfile);
        const adminBadge=document.getElementById('profile-admin-badge');
        if(adminBadge) adminBadge.classList.toggle('hidden',!(this.authUser&&this.profile?.isAdmin===true));
        set('profile-email',this.authUser?(this.profile?.email||this.authUser.email||'Signed in'):(hasGuestServerSession?'Guest account · server-side profile active':'Sign in to manage and sync your profile'));
        const canonicalPracticed = hasServerIdentity && Number.isFinite(Number(this.profile?.questionsPracticed))
            ? Math.max(0,Number(this.profile.questionsPracticed)) : practiced.size;
        set('profile-seen-count',metric(canonicalPracticed)); set('profile-attempt-count',metric(attempts)); set('profile-best-score',metric(best.toFixed(2))); set('profile-accuracy',metric(accuracyText));
        set('profile-live-rank',this.profile?.weeklyRank || '—'); set('profile-best-rank',this.profile?.highestRank || this.profile?.rank || '—');
        set('profile-highest-weekly-rp',metric(Math.max(0,Number(this.profile?.highestWeeklyRP)||0).toLocaleString()));
        set('profile-weekly-rp',metric(Math.max(0,Number(this.profile?.weeklyRP ?? this.profile?.weeklyRankPoints)||0).toLocaleString()));
        set('profile-lifetime-rp',metric(Math.max(0,Number(this.profile?.totalRP ?? this.profile?.TotalRP ?? this.profile?.lifetimeRP ?? this.profile?.LifetimeRP)||0).toLocaleString()));
        set('profile-monthly-rp',metric(Math.max(0,Number(this.profile?.monthlyRP)||0).toLocaleString()));
        set('profile-highest-monthly-rp',metric(Math.max(0,Number(this.profile?.highestMonthlyRP)||Number(this.profile?.monthlyRP)||0).toLocaleString()));
        let accountProgress = {};
        try { accountProgress = typeof this.getAccountProgress === 'function' ? this.getAccountProgress() || {} : {}; } catch (_) {}
        // Streak is shown only in the dashboard's top-right control. Keep the
        // latest locally saved value intact instead of rendering a false zero
        // when the server is offline or returns an older snapshot.
        const coverageTotal=this.questionBank.length;
        const bankQuestionIds=new Set(this.questionBank.map(question=>String(question?.id)).filter(Boolean));
        const coveredCount=[...answered].filter(id=>bankQuestionIds.has(String(id))).length;
        const coverage=coverageTotal?Math.min(100,(coveredCount/coverageTotal)*100):0;
        set('profile-coverage',`${coverage.toFixed(0)}%`);
        set('profile-coverage-count',`${coveredCount.toLocaleString()} / ${coverageTotal.toLocaleString()} questions covered`);
        const bar=document.getElementById('profile-progress-bar');if(bar)bar.style.width=`${coverage}%`;
        const note=document.getElementById('profile-performance-note');if(note) note.textContent=!progressVerified?'আপনার performance data এখনো verify করা যায়নি।':attempts?('আপনার গড় Accuracy '+accuracyText+' এবং Best Score '+best.toFixed(2)+'। ধারাবাহিক practice করলে এই trend আরও উন্নত হবে।'):'এখনও কোনো exam attempt নেই। Practice বা Model Test শুরু করুন—আপনার progress এখানে automatically তৈরি হবে।';
        const action=document.getElementById('profile-auth-action');if(action)action.textContent=(this.authUser||hasGuestServerSession)?'Account':'Create Account';
        const formatExamDate = item => {
            // Prefer the actual exam start timestamp. Older date-only values cannot
            // reliably provide a time, so never invent one for those records.
            const rawTimestamp = Number(item?.startedAt || item?.attemptId);
            let date = Number.isFinite(rawTimestamp) && rawTimestamp > 100000000000
                ? new Date(rawTimestamp)
                : null;
            if (!date && item?.date) {
                const parsed = new Date(item.date);
                if (!Number.isNaN(parsed.getTime()) && parsed.getFullYear() >= 2020) date = parsed;
            }
            if (!date || Number.isNaN(date.getTime())) return 'সময় পাওয়া যায়নি';
            const parts = new Intl.DateTimeFormat('en-US', {
                weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
                hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Dhaka'
            }).formatToParts(date);
            const part = type => parts.find(entry => entry.type === type)?.value || '';
            return part('weekday') + ' ' + part('month') + ' ' + part('day') + ' ' +
                part('year') + ' ' + part('hour') + ':' + part('minute') + part('dayPeriod').toLowerCase();
        };
        const tbody=document.getElementById('prog-history-tbody');
        if(tbody){tbody.innerHTML=''; history.slice(0,10).forEach(item=>{
            const tr=document.createElement('tr');
            const canReview=!!item.reviewData?.questions?.length && Array.isArray(item.reviewData.userAnswers);
            tr.className='transition '+(canReview?'cursor-pointer hover:bg-medical-50 dark:hover:bg-medical-900/20':'hover:bg-gray-50 dark:hover:bg-gray-700/50');
            if(canReview){tr.tabIndex=0;tr.setAttribute('role','button');tr.title='ক্লিক করে এই পরীক্ষার Answer Review দেখুন';}
            tr.innerHTML=`<td class="py-3 px-4 font-medium">${this.escapeHtml(formatExamDate(item))}</td><td class="py-3 px-4 capitalize">${this.escapeHtml(item.mode || 'Exam')}</td><td class="py-3 px-4">${this.escapeHtml(item.subject || '—')}</td><td class="py-3 px-4 font-bold text-medical-600">${this.escapeHtml(item.score ?? '0')} / ${this.escapeHtml(item.total ?? 0)}</td><td class="py-3 px-4">${this.escapeHtml(item.accuracy || '0%')}</td><td class="py-3 px-4 text-emerald-600 font-semibold">${item.correctCount ?? '—'}</td><td class="py-3 px-4 text-rose-600 font-semibold">${item.wrongCount ?? '—'}</td><td class="py-3 px-4 text-amber-600 font-semibold">${item.skippedCount ?? '—'}</td><td class="py-3 px-4 text-gray-500" data-label="পরীক্ষায় ব্যয়িত সময়">${this.escapeHtml(item.timeUsed || '—')}</td>`;
            if(canReview){
                const open=()=>this.openSavedExamReview(item.attemptId);
                tr.addEventListener('click',open);
                tr.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();open();}});
            }
            tbody.appendChild(tr);
        });}
        // Visitor progress is local-only. For an authenticated/guest identity,
        // expose the in-flight server request so the initial readiness barrier can
        // wait until the canonical exam history and account snapshot are rendered.
        const league = window.MedGlobalLeague;
        let serverProgressPromise = null;
        if (hasServerIdentity && league && typeof league.getProgress === 'function') {
            const serverSnapshotIsFresh = this.__serverProgressOwner === identity &&
                Array.isArray(this.serverExamHistory) && this.__serverProgressFetchedAt &&
                Date.now() - this.__serverProgressFetchedAt <= 30000;
            if (!options.skipServerRefresh && !serverSnapshotIsFresh) {
                if (this.__serverProgressPromise && this.__serverProgressPromiseOwner === identity) {
                    serverProgressPromise = this.__serverProgressPromise;
                } else {
                    const appInstance = this;
                    const requestIdentity = identity;
                    const requestSequence = (Number(this.__serverProgressRequestSequence) || 0) + 1;
                    this.__serverProgressRequestSequence = requestSequence;
                    this.__serverProgressRequestOwner = requestIdentity;
                    this.__serverProgressPromiseOwner = requestIdentity;
                    this.__serverProgressLoading = true;
                    serverProgressPromise = Promise.resolve().then(() => league.getProgress()).then(response => {
                        if (requestSequence !== appInstance.__serverProgressRequestSequence ||
                            appInstance.getLocalIdentityKey() !== requestIdentity) {
                            throw new Error('Account identity changed while progress was loading.');
                        }
                        if (!response || !Array.isArray(response.attempts)) {
                            throw new Error('Server progress response is incomplete.');
                        }
                        const serverAttempts = response.attempts;
                        const localAttempts = JSON.parse(localStorage.getItem(appInstance.getHistoryKey()) || '[]');
                        const normalizeAttemptId = value => String(value ?? '').split('-').pop();
                        const serverIds = new Set(serverAttempts.map(item => normalizeAttemptId(item?.attemptId)).filter(Boolean));
                        const unsyncedLocalAttempts = localAttempts.filter(item => item && item.attemptId &&
                            !serverIds.has(normalizeAttemptId(item.attemptId)));
                        const mergedById = new Map();
                        [...serverAttempts, ...unsyncedLocalAttempts].forEach(item => {
                            if (!item) return;
                            const key = normalizeAttemptId(item.attemptId) || JSON.stringify([item.date, item.mode, item.score, item.total]);
                            const existing = mergedById.get(key);
                            if (!existing || (!existing.reviewData && item.reviewData)) mergedById.set(key, item);
                        });
                        appInstance.serverExamHistory = Array.from(mergedById.values())
                            .sort((a, b) => Number(normalizeAttemptId(b.attemptId)) - Number(normalizeAttemptId(a.attemptId)));
                        appInstance.__serverProgressOwner = requestIdentity;
                        appInstance.__serverProgressFetchedAt = Date.now();
                        appInstance.loadProgressStats({ skipServerRefresh: true });
                        return { attempts: appInstance.serverExamHistory, user: appInstance.profile || null };
                    }).catch(error => {
                        if (requestSequence === appInstance.__serverProgressRequestSequence &&
                            appInstance.getLocalIdentityKey() === requestIdentity) {
                            console.warn('[Account progress] Server sync failed; available local history remains visible.', error);
                        }
                        throw error;
                    }).finally(() => {
                        if (requestSequence === appInstance.__serverProgressRequestSequence &&
                            appInstance.__serverProgressRequestOwner === requestIdentity) {
                            appInstance.__serverProgressLoading = false;
                            appInstance.__serverProgressRequestOwner = '';
                            appInstance.__serverProgressPromise = null;
                            appInstance.__serverProgressPromiseOwner = '';
                        }
                    });
                    this.__serverProgressPromise = serverProgressPromise;
                }
            } else if (serverSnapshotIsFresh) {
                serverProgressPromise = Promise.resolve({ attempts: this.serverExamHistory, user: this.profile || null });
            }
        }
        if (options.awaitServer && hasServerIdentity) {
            if (!serverProgressPromise) {
                return Promise.reject(new Error('Account progress service is unavailable; server history could not be verified.'));
            }
            return serverProgressPromise.then(() => ({ success: true, source: 'server' }));
        }
        if (serverProgressPromise) serverProgressPromise.catch(() => {});
        return Promise.resolve({ success: true, source: hasCurrentServerHistory ? 'server' : 'local' });
    }

    clearStorageHistory() {
        if (confirm("আপনি কি সমস্ত পরীক্ষার ইতিহাস মুছে ফেলতে চান?")) {
            localStorage.removeItem(this.getHistoryKey());
            this.loadProgressStats();
        }
    }
}



// Inject animated save-state dots without a separate stylesheet.
(function addMedicalProfileSaveStyles() {
    if (document.getElementById('medical-profile-save-styles')) return;
    const style = document.createElement('style');
    style.id = 'medical-profile-save-styles';
    style.textContent = '.medical-save-dots{display:inline-flex;margin-left:.25rem}.medical-save-dots i{font-style:normal;opacity:.25;animation:medicalSaveDot 1s infinite}.medical-save-dots i:nth-child(2){animation-delay:.18s}.medical-save-dots i:nth-child(3){animation-delay:.36s}@keyframes medicalSaveDot{0%,70%,100%{opacity:.25;transform:translateY(0)}35%{opacity:1;transform:translateY(-2px)}}#medical-profile-save:disabled{opacity:.7;cursor:wait}';
    document.head.appendChild(style);
})();

window.app = new MedicalExamApp();
// Let feature adapters attach as soon as the app instance exists.
// Final medical-app-ready remains reserved for the completed initial-data barrier.
window.dispatchEvent(new Event('medical-app-instance-ready'));

window.addEventListener('student-auth-state-resolved', function () {
    const appInstance = window.app;
    if (!appInstance) return;
    appInstance.resetServerProgressForIdentity();
    appInstance.renderAccountProfile();
    if (appInstance.__initialLoadingComplete) appInstance.loadProgressStats();
});

// The app instance dispatches medical-app-ready after the section readiness coordinator settles.

/* Private per-account activity notification state adapter.
 * This reuses the modular Firestore instance already owned by the app.
 * The notification UI checks auth.currentUser matches the target uid before every read/write.
 */
window.MedActivityNotificationStore = Object.freeze({
    async get(uid) {
        const user = auth.currentUser;
        if (!user || !uid || user.uid !== String(uid)) {
            throw new Error('Activity notification storage requires the matching signed-in user.');
        }
        if (!window.MedGlobalLeague || typeof window.MedGlobalLeague.getNotificationState !== 'function') {
            throw new Error('Supabase notification storage is not initialized.');
        }
        const result = await window.MedGlobalLeague.getNotificationState();
        return result && result.state ? { userId: String(uid), state: result.state, updatedAt: result.updatedAt || null } : null;
    },
    async set(uid, payload) {
        const user = auth.currentUser;
        if (!user || !uid || user.uid !== String(uid)) {
            throw new Error('Activity notification storage requires the matching signed-in user.');
        }
        if (!window.MedGlobalLeague || typeof window.MedGlobalLeague.saveNotificationState !== 'function') {
            throw new Error('Supabase notification storage is not initialized.');
        }
        return await window.MedGlobalLeague.saveNotificationState(payload);
    }
});

function sanitizeExamRewardStatusMessage(message, fallback) {
    const value = String(message || '');
    return /\\bguest\\b|visitor/i.test(value) ? fallback : (value || fallback);
}

window.updateExamRewardDisplay = function (reward) {
    const panel = document.getElementById('exam-reward-summary');
    if (!panel || !reward) return;
    const activeAttempt = String(panel.dataset.attemptId || '');
    const rewardAttempt = String(reward.attemptId || '');
    if (activeAttempt && rewardAttempt && activeAttempt !== rewardAttempt) return;
    const xpEl = document.getElementById('res-xp-earned');
    const rpEl = document.getElementById('res-rp-earned');
    const pbEl = document.getElementById('res-pb-earned');
    const rankEl = document.getElementById('res-rank-earned');
    const statusEl = document.getElementById('res-reward-status');
    let accountSyncCta = panel.querySelector('#account-result-sync-cta');
    if (reward.localOnly) {
        if (xpEl) xpEl.textContent = '—';
        if (rpEl) rpEl.textContent = '—';
        if (pbEl) pbEl.textContent = '—';
        if (rankEl) rankEl.textContent = '';
        if (statusEl) statusEl.textContent = sanitizeExamRewardStatusMessage(reward.message, 'Registered account sign-in is required before this result can sync.');
        panel.dataset.rewardState = 'local-only';
        if (!accountSyncCta) {
            accountSyncCta = document.createElement('button');
            accountSyncCta.id = 'account-result-sync-cta';
            accountSyncCta.type = 'button';
            accountSyncCta.className = 'mt-3 inline-flex items-center justify-center rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2';
            accountSyncCta.textContent = 'Login করে progress sync করুন';
            accountSyncCta.addEventListener('click', () => {
                if (typeof window.redirectToLogin === 'function') window.redirectToLogin();
            });
            panel.appendChild(accountSyncCta);
        }
        accountSyncCta.hidden = false;
        return;
    }
    if (accountSyncCta) accountSyncCta.hidden = true;
    if (reward.success && !reward.pending) {
        const xp = reward.xpGained == null || !Number.isFinite(Number(reward.xpGained)) ? null : Number(reward.xpGained);
        const rp = reward.rankPointsDelta == null || !Number.isFinite(Number(reward.rankPointsDelta)) ? null : Number(reward.rankPointsDelta);
        const pb = reward.pbGained == null || !Number.isFinite(Number(reward.pbGained)) ? null : Number(reward.pbGained);
        if (xpEl) xpEl.textContent = xp == null ? '—' : ((xp >= 0 ? '+' : '') + xp.toLocaleString() + ' XP');
        if (rpEl) rpEl.textContent = rp == null ? '—' : ((rp >= 0 ? '+' : '') + rp.toLocaleString() + ' RP');
        if (pbEl) pbEl.textContent = pb == null ? '—' : ('+' + pb.toLocaleString() + ' PB');
        if (rankEl) rankEl.textContent = reward.rank ? ('বর্তমান Rank: ' + reward.rank) : '';
        if (statusEl) {
            statusEl.textContent = (xp == null || rp == null || pb == null)
                ? 'API থেকে result এসেছে, কিন্তু XP/RP/PB-এর কোনো amount response-এ পাওয়া যায়নি।'
                : (reward.fallbackUsed
                    ? 'Medical API result sync হয়নি; confirmed XP/RP/PB amount দেখানো হবে।'
                    : (reward.synced ? 'Medical API থেকে XP/RP/PB sync হয়েছে।' : 'API থেকে reward পাওয়া গেছে।'));
        }
        panel.dataset.rewardState = (xp == null || rp == null || pb == null) ? 'amount-unavailable' : (reward.fallbackUsed ? 'fallback' : 'synced');
        return;
    }
    if (reward.pending) {
        if (xpEl) xpEl.textContent = 'Pending';
        if (rpEl) rpEl.textContent = 'Pending';
        if (pbEl) pbEl.textContent = 'Pending';
        if (rankEl) rankEl.textContent = '';
        if (statusEl) statusEl.textContent = sanitizeExamRewardStatusMessage(reward.message, 'Medical API থেকে XP ও RP নিশ্চিত করা হচ্ছে।');
        panel.dataset.rewardState = 'pending';
        return;
    }
    if (xpEl) xpEl.textContent = '—';
    if (rpEl) rpEl.textContent = '—';
    if (pbEl) pbEl.textContent = '—';
    if (rankEl) rankEl.textContent = '';
    if (statusEl) statusEl.textContent = sanitizeExamRewardStatusMessage(reward.message, 'এই result-এর reward এখনো নিশ্চিত হয়নি।');
    panel.dataset.rewardState = 'unavailable';
};

let isWrongFiltered = false;
let originalQuestionStates = new Map();

window.toggleWrongQuestions = function() {
    const btn = document.getElementById("wrong-btn");
    const container = document.getElementById("review-list-container");

    if (!container) {
        console.error("review-list-container not found!");
        return;
    }

    const questions = container.querySelectorAll(":scope > div");

    if (!isWrongFiltered) {
        originalQuestionStates.clear();

        let foundWrongOrSkipped = false;

        questions.forEach(question => {
            const text = question.innerText || "";

            const isWrongOrSkipped =
                /ভুল উত্তর|উত্তর দেওয়া হয়নি|উত্তর দেওয়া হয়নি|উত্তর দেয়া হয়নি|উত্তর দেয়া হয়নি|Wrong|Incorrect|Skipped/i.test(text);

            originalQuestionStates.set(question, question.hidden);

            question.hidden = !isWrongOrSkipped;

            if (isWrongOrSkipped) {
                foundWrongOrSkipped = true;
            }
        });

        if (!foundWrongOrSkipped) {
            originalQuestionStates.forEach((wasHidden, question) => {
                if (question.isConnected) {
                    question.hidden = wasHidden;
                }
            });

            originalQuestionStates.clear();

            alert("কোনো ভুল বা উত্তর না দেওয়া প্রশ্ন পাওয়া যায়নি!");
            return;
        }

        isWrongFiltered = true;

        if (btn) {
            btn.innerText = "সব প্রশ্ন দেখুন";
            btn.style.backgroundColor = "#2ecc71";
        }

    } else {
        originalQuestionStates.forEach((wasHidden, question) => {
            if (question.isConnected) {
                question.hidden = wasHidden;
            }
        });

        originalQuestionStates.clear();
        isWrongFiltered = false;

        if (btn) {
            btn.innerText = "See Wrong Questions";
            btn.style.backgroundColor = "#dc3545";
        }
    }
}

window.handleSubmit = async function() {
  const emailInput = document.getElementById('emailInput');
  const passwordInput = document.getElementById('passwordInput');
  const email = emailInput ? emailInput.value.trim() : '';
  const pass = passwordInput ? passwordInput.value : '';

  if (!email) {
    alert('* Please enter your email address');
    return;
  }
  if (!pass) {
    alert('Please enter your password.');
    return;
  }

  try {
    const userCredential = await signInWithEmailAndPassword(auth, email, pass);
    alert('Login Successful!');
    window.location.href = new URL('./', window.location.href).href;
  } catch (error) {
    alert('Error: ' + error.message);
  }
}

// Account deletion visibility is role-driven and fails closed until identity/role is confirmed.
const matAccountDeletionState_ = {
    userId: '',
    identity: 'unknown',
    authReady: false,
    role: 'pending',
    roleCheckInFlight: false,
    isAdmin: false,
    guestEligible: false
};

function matSetAccountElementHidden_(element, hidden) {
    if (!element) return;
    const shouldHide = Boolean(hidden);
    element.hidden = shouldHide;
    element.classList.toggle('hidden', shouldHide);
    if (shouldHide) element.setAttribute('aria-hidden', 'true');
    else element.removeAttribute('aria-hidden');
}

function matSetAccountDeletionContext_({ user = null, identity = 'unknown', authReady = false, isAdmin = false, guestEligible = false } = {}) {
    const profile = window.app?.profile || {};
    const uid = String(user?.uid || (identity === 'guest'
        ? profile.userId || profile.uid || (() => { try { return localStorage.getItem('med_sheet_guest_id_v1') || 'guest-session'; } catch (_) { return 'guest-session'; } })()
        : ''));
    const identityChanged = matAccountDeletionState_.userId !== uid ||
        (matAccountDeletionState_.identity !== identity && identity === 'registered');
    if (identityChanged) {
        matAccountDeletionState_.userId = uid;
        matAccountDeletionState_.role = 'pending';
        matAccountDeletionState_.roleCheckInFlight = false;
        matAccountDeletionState_.isAdmin = false;
    }

    matAccountDeletionState_.identity = identity;
    matAccountDeletionState_.authReady = Boolean(authReady);
    matAccountDeletionState_.guestEligible = Boolean(guestEligible && identity === 'guest');
    if (isAdmin) {
        matAccountDeletionState_.isAdmin = true;
        matAccountDeletionState_.role = 'admin';
        matAccountDeletionState_.roleCheckInFlight = false;
    } else if (identity !== 'registered') {
        matAccountDeletionState_.role = 'not-required';
        matAccountDeletionState_.roleCheckInFlight = false;
    } else if (matAccountDeletionState_.role === 'not-required') {
        matAccountDeletionState_.role = 'pending';
    }
    matSyncAccountDangerZoneVisibility_();
}

function matSetAccountDeletionRole_(uid, role) {
    if (String(uid || '') !== matAccountDeletionState_.userId ||
        matAccountDeletionState_.identity !== 'registered') return;
    matAccountDeletionState_.role = role;
    matAccountDeletionState_.roleCheckInFlight = false;
    if (role === 'admin') matAccountDeletionState_.isAdmin = true;
    matSyncAccountDangerZoneVisibility_();
}

function matSyncAccountDangerZoneVisibility_() {
    const state = matAccountDeletionState_;
    const adminManagementOpen = window.__matAdminManagementOpen === true;
    const isAdmin = state.isAdmin || state.role === 'admin';
    const showRegisteredDelete = state.authReady && state.identity === 'registered' &&
        state.role === 'non-admin' && !isAdmin && !adminManagementOpen;
    const showGuestDelete = state.authReady && state.identity === 'guest' &&
        state.guestEligible && !isAdmin && !adminManagementOpen;
    const showLogout = state.authReady && (state.identity === 'registered' || state.identity === 'guest');

    matSetAccountElementHidden_(document.getElementById('account-delete-card'), !showRegisteredDelete);
    matSetAccountElementHidden_(document.getElementById('account-guest-delete-card'), !showGuestDelete);
    matSetAccountElementHidden_(document.getElementById('account-logout-card'), !showLogout);

    const hasDeleteAction = showRegisteredDelete || showGuestDelete;
    matSetAccountElementHidden_(document.getElementById('account-danger-zone'), adminManagementOpen || !(hasDeleteAction || showLogout));
    matSetAccountElementHidden_(document.getElementById('account-danger-zone-heading'), !hasDeleteAction || adminManagementOpen);
    matSetAccountElementHidden_(document.getElementById('account-danger-zone-description'), !hasDeleteAction || adminManagementOpen);
}

// Admin management actions for other users are separate; these events only suppress
// the signed-in Admin's own Account Settings deletion controls.
window.addEventListener('mat:admin-management-open', () => {
    window.__matAdminManagementOpen = true;
    matSyncAccountDangerZoneVisibility_();
});
window.addEventListener('mat:admin-management-close', () => {
    window.__matAdminManagementOpen = false;
    if (typeof refreshGuestDeletionCard === 'function') refreshGuestDeletionCard();
    matSyncAccountDangerZoneVisibility_();
});

// A backend-confirmed Registered profile immediately removes the Guest-only action.
window.addEventListener('student-progress-updated', (event) => {
    const profile = event.detail || {};
    if (profile.source !== 'medical-sheets-api' ||
        String(profile.accountType || profile.AccountType || '').toUpperCase() !== 'REGISTERED') return;
    const profileId = String(profile.userId || profile.uid || '');
    const activeId = String(window.app?.profile?.userId || window.app?.profile?.uid || '');
    if (profileId && activeId && profileId !== activeId) return;
    if (window.app?.profile) window.app.profile.accountType = 'REGISTERED';
    if (typeof window.app?.renderAccountProfile === 'function') window.app.renderAccountProfile();
    else {
        matSetAccountDeletionContext_({
            user: auth.currentUser,
            identity: 'registered',
            authReady: true,
            isAdmin: window.app?.profile?.isAdmin === true,
            guestEligible: false
        });
    }
});

// ফায়ারবেস অথেন্টিকেশন লিসেনার ও ডাইনামিক বাটন আপডেট
onAuthStateChanged(auth, (user) => {
    const activeUser = REGISTERED_ACCOUNT_REQUIRED
        ? (user && user.isAnonymous !== true ? user : null)
        : (user || null);
    window.__matFirebaseAuthUser = activeUser;
    if (window.app) window.app.authUser = activeUser;
    // Authentication alone is not approval. Wait for the Medical Sheets profile
    // snapshot, which carries the backend-confirmed accountType.
    if (activeUser && window.__matVerifiedAdminUid !== activeUser.uid) {
        window.__matVerifiedAdmin = false;
        window.__matVerifiedAdminUid = '';
    } else if (!activeUser) {
        window.__matVerifiedAdmin = false;
        window.__matVerifiedAdminUid = '';
    }
    const authProfile = window.app?.profile || {};
    const authProfileType = String(authProfile.accountType || '').toUpperCase();
    const authHasGuestToken = (() => { try { return !!localStorage.getItem('med_sheet_guest_token_v1') && !localStorage.getItem('med_guest_session_expired_v1'); } catch (_) { return false; } })();
    const authProfileUid = String(authProfile.userId || authProfile.uid || '');
    const authProfileMatches = !authProfileUid || !activeUser || authProfileUid === activeUser.uid;
    const authProfileAdmin = authProfile.isAdmin === true && authProfileMatches;
    const authIdentity = authProfileType === 'REGISTERED' || !!activeUser
        ? 'registered'
        : (authProfileType === 'GUEST' && authHasGuestToken && authProfileMatches && (!user || user.isAnonymous === true)
            ? 'guest'
            : (user ? 'unknown' : 'visitor'));
    matSetAccountDeletionContext_({
        user,
        identity: authIdentity,
        authReady: true,
        isAdmin: authProfileAdmin || (window.__matVerifiedAdmin === true && window.__matVerifiedAdminUid === String(user?.uid || '')),
        guestEligible: authIdentity === 'guest' && Boolean(window.MedGlobalLeague && authProfile && authHasGuestToken)
    });
    if (typeof refreshGuestDeletionCard === 'function') refreshGuestDeletionCard();
    window.dispatchEvent(new CustomEvent('mat:firebase-auth-ready', { detail: { signedIn: !!activeUser } }));
    const sidebarSettingsButton = document.getElementById('sidebar-account-settings-button');
    if (sidebarSettingsButton) {
        sidebarSettingsButton.setAttribute('aria-label', 'Account settings');
        sidebarSettingsButton.setAttribute('title', 'Account settings');
        const icon = sidebarSettingsButton.querySelector('i');
        if (icon) icon.className = 'fa-solid fa-gear';
    }
    const profileAccountType = String(window.app?.profile?.accountType || '').toUpperCase();
    const hasActiveGuestToken = (() => { try { return !!localStorage.getItem('med_sheet_guest_token_v1') && !localStorage.getItem('med_guest_session_expired_v1'); } catch (_) { return false; } })();
    const isGuestProfile = user ? user.isAnonymous === true : profileAccountType === 'GUEST' && hasActiveGuestToken;
    const isRegisteredUser = Boolean(activeUser);
    const accountAuthTarget = document.getElementById('account-profile-auth-target');
    if (accountAuthTarget) {
        accountAuthTarget.innerHTML = isRegisteredUser
            ? '<button type="button" class="account-auth-button account-auth-logout" onclick="window.handleLogout()"><i class="fa-solid fa-right-from-bracket" aria-hidden="true"></i> Log out</button>'
            : '<button type="button" class="account-auth-button account-auth-login" onclick="window.redirectToLogin()"><i class="fa-solid fa-right-to-bracket" aria-hidden="true"></i> Sign in</button>';
    }
    const accountLogoutCard = document.getElementById('account-logout-card');
    if (accountLogoutCard) accountLogoutCard.classList.toggle('hidden', !isRegisteredUser);
    matSyncAccountDangerZoneVisibility_();
    const authContainers = document.querySelectorAll('.auth-btn-target');
    authContainers.forEach(container => {
        container.innerHTML = isRegisteredUser
            ? `<button type="button" aria-label="Logout" title="Logout" onclick="window.handleLogout()" class="inline-flex items-center justify-center w-9 h-9 p-0 text-sm font-semibold text-red-400 bg-red-500/10 border border-red-500/40 rounded-lg hover:bg-red-500/20 transition-all outline-none cursor-pointer"><i class="fa-solid fa-right-from-bracket" aria-hidden="true"></i></button>`
            : `<button type="button" aria-label="Login" title="Login" onclick="window.redirectToLogin()" class="inline-flex items-center justify-center w-9 h-9 p-0 text-sm font-semibold text-emerald-400 bg-transparent border border-emerald-500/40 rounded-lg hover:bg-emerald-500/10 transition-all outline-none cursor-pointer"><i class="fa-solid fa-right-to-bracket" aria-hidden="true"></i></button>`;
    });
});

// গ্লোবাল রিডাইরেক্ট এবং লগআউট ফাংশন
window.redirectToLogin = function() {
    if (window.app && typeof window.app.requireRegisteredAccess === 'function' && !window.app.isRegisteredAccount()) {
        window.app.requireRegisteredAccess('account');
        return;
    }
    window.location.href = new URL('./login/', document.baseURI).href;
};

window.redirectToRegister = function() {
    // Keep the existing Guest-to-registered handoff when opening registration.
    try { window.MedGlobalLeague?.preserveActiveGuestForRegisteredLogin?.(); } catch (error) { console.warn("Guest preservation before registration navigation failed:", error); }
    window.location.href = new URL("./register/", document.baseURI).href;
};

window.handleLogout = function() {
    const currentUser = auth.currentUser;
    const profile = window.app?.profile || {};
    const isGuest = String(profile.accountType || '').toUpperCase() === 'GUEST' && !!localStorage.getItem('med_sheet_guest_token_v1');
    const isRegistered = !!currentUser && !currentUser.isAnonymous && !isGuest;
    if (!isRegistered && !isGuest) return;
    if (document.getElementById('logout-confirmation-modal')) return;
    const overlay = document.createElement('div');
    overlay.id = 'logout-confirmation-modal';
    overlay.className = 'fixed inset-0 z-[10000] flex items-center justify-center bg-slate-950/60 p-4';
    overlay.innerHTML = `<section role="dialog" aria-modal="true" aria-labelledby="logout-confirmation-title" class="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900"><div class="mb-3 flex items-center gap-3"><span class="flex h-11 w-11 items-center justify-center rounded-full bg-red-100 text-red-600"><i class="fa-solid fa-right-from-bracket"></i></span><h2 id="logout-confirmation-title" class="text-lg font-bold">লগআউট নিশ্চিত করুন</h2></div><p class="mb-5 text-sm leading-6">${isGuest ? 'Guest account থেকে logout করবেন? পরে validity থাকলে এই ডিভাইসে আবার continue করতে পারবেন।' : 'আপনি কি সত্যিই account থেকে logout করতে চান?'}</p><div class="flex justify-end gap-2"><button type="button" data-logout-cancel class="rounded-xl border px-4 py-2">বাতিল</button><button type="button" data-logout-confirm class="rounded-xl bg-red-600 px-4 py-2 text-white">লগআউট</button></div></section>`;
    document.body.appendChild(overlay);
    const closeDialog = () => overlay.remove();
    overlay.querySelector('[data-logout-cancel]').addEventListener('click', closeDialog);
    overlay.addEventListener('click', event => { if (event.target === overlay) closeDialog(); });
    overlay.addEventListener('keydown', event => { if (event.key === 'Escape') closeDialog(); });
    const confirmButton = overlay.querySelector('[data-logout-confirm]');
    confirmButton.addEventListener('click', async () => {
        confirmButton.disabled = true;
        confirmButton.textContent = 'লগআউট হচ্ছে...';
        try {
            if (isGuest) {
                const api = window.MedGlobalLeague;
                if (!api?.logoutGuestAccount) throw new Error('Guest logout service এখনো প্রস্তুত নয়।');
                api.logoutGuestAccount();
            } else if (auth.currentUser) {
                await signOut(auth);
                // After every Registered logout, return to the most recently used
                // saved Guest account when one exists. Otherwise remain a public visitor.
                const guestAccess = window.MedGlobalLeague;
                if (guestAccess && typeof guestAccess.restoreMostRecentGuestAccount === 'function') {
                    try {
                        await guestAccess.restoreMostRecentGuestAccount();
                    } catch (restoreError) {
                        console.warn('Could not automatically restore the previous Guest account:', restoreError);
                    }
                }
            }
            localStorage.removeItem('med_guest_mode');
            window.location.reload();
        } catch (error) {
            console.error('Logout Error:', error);
            closeDialog();
            alert(error?.message || 'লগআউট করতে ব্যর্থ হয়েছে।');
        }
    });
    overlay.querySelector('[data-logout-cancel]').focus();
};

/**
 * Double-confirmed, password-verified account deletion.
 * Password reset exactly reuses Firebase sendPasswordResetEmail from the existing
 * Medical-Admission-Tracker-login website's Forgot Password flow.
 */
function refreshGuestDeletionCard() {
    const card = document.getElementById('account-guest-delete-card');
    if (!card) return;
    const profile = window.app?.profile || {};
    const currentUser = auth.currentUser || window.app?.authUser || null;
    const hasGuestToken = !!localStorage.getItem('med_sheet_guest_token_v1') && !localStorage.getItem('med_guest_session_expired_v1');
    const isAdmin = profile.isAdmin === true || (window.__matVerifiedAdmin === true && window.__matVerifiedAdminUid === String(currentUser?.uid || ''));
    const isRegisteredUser = !!currentUser && currentUser.isAnonymous !== true;
    const isConfirmedRegisteredProfile = String(profile.accountType || '').toUpperCase() === 'REGISTERED';
    const isAdminManagementOpen = window.__matAdminManagementOpen === true;
    const isGuest = !isAdminManagementOpen && !isAdmin && !isRegisteredUser && !isConfirmedRegisteredProfile && (
      currentUser
        ? currentUser.isAnonymous === true && String(profile.accountType || '').toUpperCase() === 'GUEST' && hasGuestToken
        : String(profile.accountType || '').toUpperCase() === 'GUEST' && hasGuestToken
    );
    // Keep Guest deletion available only to the currently verified Guest identity.
    if (isGuest) {
        matSetAccountDeletionContext_({
            user: currentUser,
            identity: 'guest',
            authReady: true,
            isAdmin: false,
            guestEligible: true
        });
    } else if (matAccountDeletionState_.identity === 'guest') {
        matAccountDeletionState_.guestEligible = false;
        matSyncAccountDangerZoneVisibility_();
    }
    const title = card.querySelector('h3');
    const description = card.querySelector('p');
    const start = card.querySelector('#account-guest-delete-start');
    let pending = card.querySelector('#guest-deletion-pending');
    let cancel = card.querySelector('#guest-deletion-cancel');
    if (!pending) {
      pending = document.createElement('div');
      pending.id = 'guest-deletion-pending';
      pending.className = 'hidden mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200';
      card.appendChild(pending);
    }
    if (!cancel) {
      cancel = document.createElement('button');
      cancel.id = 'guest-deletion-cancel';
      cancel.type = 'button';
      cancel.className = 'hidden mt-2 rounded-xl border border-amber-500 px-4 py-2 text-sm font-bold text-amber-800 hover:bg-amber-100 dark:text-amber-200 dark:hover:bg-amber-950/50';
      cancel.textContent = 'Cancel deletion';
      card.appendChild(cancel);
      cancel.addEventListener('click', async () => {
        cancel.disabled = true;
        try {
          const api = window.MedGlobalLeague;
          if (!api?.cancelGuestDeletion) throw new Error('Guest deletion API এখনো প্রস্তুত নয়।');
          await api.cancelGuestDeletion();
          refreshGuestDeletionCard();
          alert('Guest account deletion cancelled. আপনার account স্বাভাবিকভাবে চালু আছে।');
        } catch (error) {
          alert(error?.message || 'Deletion cancel করা যায়নি।');
        } finally { cancel.disabled = false; }
      });
    }
    if (!isGuest) {
      if (title) title.textContent = 'Delete Account';
      if (pending) pending.classList.add('hidden');
      if (cancel) cancel.classList.add('hidden');
      matSyncAccountDangerZoneVisibility_();
      return;
    }
    const isPending = profile.guestDeletionPending === true && !!profile.guestDeletionScheduledAt;
    if (title) title.textContent = isPending ? 'Guest deletion pending' : 'Delete Guest Account';
    if (description) description.textContent = isPending
      ? 'আপনার Guest account এখনো চালু আছে। নির্ধারিত সময় শেষ হওয়ার আগে চাইলে deletion cancel করতে পারবেন।'
      : 'Password ছাড়াই Guest account delete request করা যাবে। দুইবার confirmation-এর পর ৭২ ঘণ্টা pending থাকবে; এই সময়ে account ব্যবহার করতে পারবেন।';
    if (start) {
      start.classList.toggle('hidden', isPending);
      start.innerHTML = '<i class="fa-solid fa-trash-can" aria-hidden="true"></i> Delete Guest account';
    }
    const deadline = isPending ? Date.parse(profile.guestDeletionScheduledAt) : NaN;
    const remainingMs = Number.isFinite(deadline) ? Math.max(0, deadline - Date.now()) : 0;
    const countdownActive = isPending && remainingMs > 0;
    if (pending) {
      pending.classList.toggle('hidden', !isPending);
      if (isPending) {
        if (countdownActive) {
          const totalSeconds = Math.floor(remainingMs / 1000);
          const days = Math.floor(totalSeconds / 86400);
          const hours = Math.floor((totalSeconds % 86400) / 3600);
          const minutes = Math.floor((totalSeconds % 3600) / 60);
          const seconds = totalSeconds % 60;
          const parts = [];
          if (days) parts.push(days + 'd');
          parts.push(String(hours).padStart(2, '0') + 'h', String(minutes).padStart(2, '0') + 'm', String(seconds).padStart(2, '0') + 's');
          pending.innerHTML = '<strong>Deletion pending</strong><div style="font-size:1.35rem;font-weight:900;letter-spacing:.04em;margin:5px 0">' + parts.join(' ') + ' remaining</div><small>সময় শেষ না হওয়া পর্যন্ত আপনার Guest account চালু থাকবে।</small>';
        } else {
          pending.textContent = '৭২ ঘণ্টার সময়সীমা শেষ হয়েছে। Server cleanup শিগগিরই deletion সম্পন্ন করবে; এই পর্যায়ে cancellation আর সম্ভব নয়।';
        }
        const adminReason = String(profile.guestDeletionReason || '').trim();
        if (adminReason) {
          const reasonBox = document.createElement('div');
          reasonBox.className = 'mt-3 rounded-lg border border-amber-300/80 bg-white/70 p-3 text-sm leading-6 dark:border-amber-700 dark:bg-slate-900/50';
          const reasonTitle = document.createElement('strong');
          reasonTitle.textContent = 'Admin-এর দেওয়া কারণ';
          const reasonText = document.createElement('p');
          reasonText.className = 'mt-1 whitespace-pre-wrap break-words';
          reasonText.textContent = adminReason;
          reasonBox.append(reasonTitle, reasonText);
          pending.appendChild(reasonBox);
        }
      }
    }
    if (cancel) cancel.classList.toggle('hidden', !countdownActive);
    if (start) start.classList.toggle('hidden', isPending);
    matSyncAccountDangerZoneVisibility_();
}
window.addEventListener('student-progress-updated', refreshGuestDeletionCard);
if (!window.__guestDeletionCountdownTimer) {
    window.__guestDeletionCountdownTimer = window.setInterval(refreshGuestDeletionCard, 1000);
}

window.handleAccountDeletion = function() {
    if (document.getElementById('account-delete-confirmation-modal')) return;
    const user = auth.currentUser || window.app?.authUser;
    const guestProfile = window.app?.profile || {};
    if (guestProfile.isAdmin === true || (window.__matVerifiedAdmin === true && window.__matVerifiedAdminUid === String(user?.uid || ''))) {
        console.warn('[Account deletion] Admin account deletion is unavailable.');
        return;
    }
    if ((user?.isAnonymous || !user) && String(guestProfile.accountType || '').toUpperCase() === 'GUEST') {
      const overlay = document.createElement('div');
      overlay.id = 'account-delete-confirmation-modal';
      overlay.className = 'fixed inset-0 z-[10001] flex items-center justify-center bg-slate-950/70 p-4';
      overlay.innerHTML = `
        <section role="dialog" aria-modal="true" class="w-full max-w-md rounded-2xl border border-red-200 bg-white p-5 shadow-2xl dark:border-red-900 dark:bg-slate-900">
          <div class="mb-3 flex items-center gap-3"><span class="flex h-11 w-11 items-center justify-center rounded-full bg-red-100 text-red-600"><i class="fa-solid fa-hourglass-half"></i></span><h2 class="text-lg font-bold text-slate-900 dark:text-white">Guest account delete করবেন?</h2></div>
          <p class="mb-4 text-sm leading-6 text-slate-600 dark:text-slate-300">প্রথম confirmation-এর পরও account delete হবে না। দ্বিতীয় confirmation দিলে ৭২ ঘণ্টার pending period শুরু হবে। এই সময়ে আপনি এই Guest account-এই পড়াশোনা ও পরীক্ষা চালিয়ে যেতে পারবেন।</p>
          <div class="flex justify-end gap-2"><button type="button" data-guest-delete-cancel class="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold">Cancel</button><button type="button" data-guest-delete-next class="rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white">Continue</button></div>
        </section>`;
      document.body.appendChild(overlay);
      const close = () => overlay.remove();
      overlay.querySelector('[data-guest-delete-cancel]').onclick = close;
      overlay.addEventListener('click', event => { if (event.target === overlay) close(); });
      overlay.querySelector('[data-guest-delete-next]').onclick = () => {
        const dialog = overlay.querySelector('[role="dialog"]');
        dialog.innerHTML = `
          <div class="mb-3 flex items-center gap-3"><span class="flex h-11 w-11 items-center justify-center rounded-full bg-red-100 text-red-600"><i class="fa-solid fa-triangle-exclamation"></i></span><h2 class="text-lg font-bold text-slate-900 dark:text-white">Final confirmation</h2></div>
          <p class="mb-4 text-sm leading-6 text-slate-600 dark:text-slate-300">আপনি কি নিশ্চিতভাবে এই Guest account delete করতে চান? Confirm করলে ৭২ ঘণ্টার countdown শুরু হবে। এই সময় account চালু থাকবে এবং Cancel deletion করা যাবে। সময় শেষ হলে account ও সংশ্লিষ্ট data স্থায়ীভাবে মুছে যাবে।</p>
          <p id="guest-delete-status" class="hidden mb-3 rounded-xl p-3 text-sm" role="status"></p>
          <div class="flex justify-end gap-2"><button type="button" data-guest-delete-back class="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold">Go back</button><button type="button" data-guest-delete-confirm class="rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white">Confirm 72-hour deletion</button></div>`;
        dialog.querySelector('[data-guest-delete-back]').onclick = () => { close(); };
        dialog.querySelector('[data-guest-delete-confirm]').onclick = async event => {
          const button = event.currentTarget;
          const status = dialog.querySelector('#guest-delete-status');
          button.disabled = true;
          button.textContent = 'Requesting…';
          status.textContent = 'Deletion request save হচ্ছে…';
          status.className = 'mb-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-950/30 dark:text-amber-200';
          status.classList.remove('hidden');
          try {
            const api = window.MedGlobalLeague;
            if (!api?.requestGuestDeletion) throw new Error('Guest deletion API এখনো প্রস্তুত নয়।');
            await api.requestGuestDeletion();
            close();
            refreshGuestDeletionCard();
            alert('আপনার Guest account-এর deletion ৭২ ঘণ্টার জন্য pending করা হয়েছে। এই সময় account ব্যবহার করতে পারবেন এবং Danger Zone থেকে cancel করতে পারবেন।');
          } catch (error) {
            status.textContent = error?.message || 'Deletion request save হয়নি।';
            button.disabled = false;
            button.textContent = 'Confirm 72-hour deletion';
          }
        };
      };
      return;
    }
    // Provider IDs are identifiers, not URLs. Use exact Set membership rather
    // than string-substring checks so host-like IDs cannot be misread as URL filters.
    const linkedProviderIds = new Set(
        Array.isArray(user?.providerData)
            ? user.providerData.map(provider => String(provider?.providerId || '')).filter(Boolean)
            : []
    );
    const hasEmailPassword = Boolean(user?.email && linkedProviderIds.has('password'));
    const hasGoogleProvider = linkedProviderIds.has('google.com');
    if (!user || user.isAnonymous || String(guestProfile.accountType || '').toUpperCase() === 'GUEST' || (!hasEmailPassword && !hasGoogleProvider)) {
        alert('এই account-এর supported sign-in provider দিয়ে sign in করে আবার চেষ্টা করুন।');
        return;
    }

    const overlay = document.createElement('div');
    overlay.id = 'account-delete-confirmation-modal';
    overlay.className = 'fixed inset-0 z-[10001] flex items-center justify-center bg-slate-950/70 p-4';
    overlay.setAttribute('role', 'presentation');
    overlay.innerHTML = `
      <section role="dialog" aria-modal="true" aria-labelledby="account-delete-title"
        class="w-full max-w-md rounded-2xl border border-red-200 bg-white p-5 shadow-2xl dark:border-red-900 dark:bg-slate-900">
        <div class="mb-3 flex items-center gap-3">
          <span class="flex h-11 w-11 items-center justify-center rounded-full bg-red-100 text-red-600 dark:bg-red-950/50 dark:text-red-300">
            <i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i>
          </span>
          <h2 id="account-delete-title" class="text-lg font-bold text-slate-900 dark:text-white">Are you sure to delete this account?</h2>
        </div>
        <p class="mb-3 text-sm leading-6 text-slate-600 dark:text-slate-300">
          এটি শুধু logout নয়। আপনার Firebase account, Medical profile, XP/RP/rank, stored exam attempts এবং Friends requests/connections স্থায়ীভাবে মুছে যাবে।
        </p>
        <p class="mb-5 rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold leading-5 text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
          এই কাজ undo করা যাবে না। চালিয়ে যেতে দ্বিতীয়বার নিশ্চিত করতে হবে এবং account password যাচাই হবে।
        </p>
        <div class="flex justify-end gap-2">
          <button type="button" data-account-delete-cancel class="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800">Cancel</button>
          <button type="button" data-account-delete-next class="rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700">Continue</button>
        </div>
      </section>
    `;
    document.body.appendChild(overlay);

    const closeDialog = () => overlay.remove();
    overlay.querySelector('[data-account-delete-cancel]').addEventListener('click', closeDialog);
    overlay.addEventListener('click', event => { if (event.target === overlay) closeDialog(); });
    overlay.addEventListener('keydown', event => { if (event.key === 'Escape') closeDialog(); });

    overlay.querySelector('[data-account-delete-next]').addEventListener('click', () => {
        const dialog = overlay.querySelector('[role="dialog"]');
        dialog.innerHTML = `
          <div class="mb-3 flex items-center gap-3">
            <span class="flex h-11 w-11 items-center justify-center rounded-full bg-red-100 text-red-600 dark:bg-red-950/50 dark:text-red-300">
              <i class="fa-solid fa-user-xmark" aria-hidden="true"></i>
            </span>
            <h2 id="account-delete-title" class="text-lg font-bold text-slate-900 dark:text-white">Are you sure to delete this account?</h2>
          </div>
          <p class="mb-2 text-sm leading-6 text-slate-600 dark:text-slate-300">Final confirmation for <strong data-account-delete-email></strong>. This permanently deletes your account and connected Medical data. Verify your identity to continue.</p>
          <form id="account-delete-form" class="space-y-3">
            ${hasEmailPassword ? `<label for="account-delete-password" class="block text-sm font-semibold text-slate-800 dark:text-slate-100">Verify current password</label>
            <input id="account-delete-password" name="password" type="password" required autocomplete="current-password"
              class="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-red-500 focus:ring-2 focus:ring-red-200 dark:border-slate-600 dark:bg-slate-950 dark:text-white"
              placeholder="Account password">
            <button type="button" data-account-delete-reset class="text-sm font-semibold text-sky-700 underline hover:text-sky-900 dark:text-sky-300">Forgot password? Send reset link</button>` : `<p class="rounded-xl bg-sky-50 p-3 text-sm text-sky-800 dark:bg-sky-950/30 dark:text-sky-200">Google account দিয়ে identity verification হবে।</p>`}
            <p id="account-delete-status" class="hidden rounded-xl p-3 text-sm leading-5" role="status" aria-live="polite"></p>
            <div class="flex justify-end gap-2 pt-2">
              <button type="button" data-account-delete-cancel class="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800">Cancel</button>
              <button type="submit" data-account-delete-final class="rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700">${hasEmailPassword ? 'Verify password &amp; delete account' : 'Verify with Google &amp; delete account'}</button>
            </div>
          </form>
        `;
        dialog.querySelector('[data-account-delete-email]').textContent = String(user.email || '');
        dialog.querySelector('[data-account-delete-cancel]').addEventListener('click', closeDialog);
        const passwordInput = dialog.querySelector('#account-delete-password');
        const status = dialog.querySelector('#account-delete-status');
        const setDeleteStatus = (message, isError = false) => {
          if (!status) return;
          status.textContent = String(message || '');
          status.classList.remove('hidden', 'bg-red-50', 'text-red-700', 'bg-emerald-50', 'text-emerald-700', 'dark:bg-red-950/30', 'dark:text-red-300', 'dark:bg-emerald-950/30', 'dark:text-emerald-300');
          status.classList.add(isError ? 'bg-red-50' : 'bg-emerald-50', isError ? 'text-red-700' : 'text-emerald-700', isError ? 'dark:bg-red-950/30' : 'dark:bg-emerald-950/30', isError ? 'dark:text-red-300' : 'dark:text-emerald-300');
        };

        const resetButton = dialog.querySelector('[data-account-delete-reset]');
        if (resetButton) resetButton.addEventListener('click', async event => {
          const button = event.currentTarget;
          button.disabled = true;
          setDeleteStatus('Medical login website-এর reset-link flow ব্যবহার করে email request পাঠানো হচ্ছে…');
          try {
            await sendPasswordResetEmail(auth, user.email);
            setDeleteStatus('Password reset link পাঠানো হয়েছে। ' + user.email + '-এর Inbox/Spam দেখুন; password reset করে ফিরে এসে আবার verification করুন।');
          } catch (error) {
            console.warn('[Account deletion] Password reset request result:', error);
            setDeleteStatus('Password reset request process করা হয়েছে। ' + user.email + '-এর Inbox/Spam দেখুন; প্রয়োজনে Medical login page-এর Forgot Password ব্যবহার করুন।');
          } finally {
            button.disabled = false;
          }
        });

        dialog.querySelector('#account-delete-form').addEventListener('submit', async event => {
          event.preventDefault();
          const confirmButton = dialog.querySelector('[data-account-delete-final]');
          const resetButton = dialog.querySelector('[data-account-delete-reset]');
          const password = String(passwordInput?.value || '');
          if (hasEmailPassword && !password) { setDeleteStatus('Account password দিন।', true); passwordInput?.focus(); return; }
          confirmButton.disabled = true;
          if (passwordInput) passwordInput.disabled = true;
          if (resetButton) resetButton.disabled = true;
          confirmButton.textContent = 'Verifying identity…';
          setDeleteStatus('Identity যাচাই হচ্ছে। তারপর account data delete হবে…');

          try {
            const liveUser = auth.currentUser;
            if (!liveUser || liveUser.uid !== user.uid) throw new Error('Active login account বদলে গেছে। আবার নিজের account-এ sign in করুন।');

            // 1. Reauthenticate with a provider already linked to this account.
            if (hasEmailPassword) {
              const credential = EmailAuthProvider.credential(liveUser.email, password);
              await reauthenticateWithCredential(liveUser, credential);
            } else if (hasGoogleProvider) {
              await reauthenticateWithPopup(liveUser, new GoogleAuthProvider());
            } else {
              throw new Error('এই account-এর জন্য supported re-authentication provider পাওয়া যায়নি।');
            }

            // 2. Delete the canonical Supabase profile and all linked operational data.
            if (!window.MedGlobalLeague || typeof window.MedGlobalLeague.deleteAccount !== 'function') {
              throw new Error('Supabase account deletion service is not ready. Account data was not deleted.');
            }
            const deletion = await window.MedGlobalLeague.deleteAccount();
            if (!deletion || deletion.deleted !== true) {
              throw new Error('Supabase did not confirm account deletion. Account data was not deleted.');
            }

            // Best-effort cleanup of old Firestore documents from the pre-Supabase era.
            // They are no longer read or written by the current profile/notification flows.
            for (const legacyCollection of ['studentActivityNotificationStates','students']) {
              try {
                await deleteDoc(doc(db, legacyCollection, liveUser.uid));
              } catch (legacyCleanupError) {
                console.warn('[Account deletion] Legacy Firestore cleanup deferred:', legacyCleanupError);
              }
            }

            await deleteUser(liveUser);

            // Remove only this account's local records; app-wide preferences remain.
            const uid = String(user.uid);
            [
              'med_history_' + uid,
              'med_seen_questions_' + uid,
              'med_answered_questions_' + uid,
              'med_practiced_questions_' + uid,
              'med_review_history_v2_' + uid,
              'med_profile_avatar_v1_' + uid,
              'med_profile_avatar_manual_v1_' + uid,
              'med_sheet_profile_v1_' + uid,
              'med_account_progress_v1_' + uid,
              'med_sheet_selected_rank_v1_' + uid,
              'med_activity_notifications_v2_' + uid
            ].forEach(key => { try { localStorage.removeItem(key); } catch (_) {} });

            try {
              const queue = JSON.parse(localStorage.getItem('med_sheet_exam_pending_v1') || '[]');
              if (Array.isArray(queue)) {
                localStorage.setItem('med_sheet_exam_pending_v1', JSON.stringify(queue.filter(item => String(item && item.userId || '') !== uid)));
              }
            } catch (_) {}
            // Clear every versioned/account-scoped leaderboard snapshot on this device.
            // Cache keys include a per-user UID, so removing only legacy fixed keys
            // would leave the deleted account visible in its old v3 cache.
            try {
              Object.keys(localStorage).filter(key =>
                key.indexOf('med_sheet_leaderboard_cache_v1') === 0
              ).forEach(key => localStorage.removeItem(key));
            } catch (_) {}
            try {
              const remembered = JSON.parse(localStorage.getItem('med_recent_accounts_v1') || '[]');
              if (Array.isArray(remembered)) {
                localStorage.setItem('med_recent_accounts_v1', JSON.stringify(remembered.filter(item =>
                  String(item && item.email || '').toLowerCase() !== String(user.email || '').toLowerCase()
                )));
              }
            } catch (_) {}
            overlay.remove();
            window.location.reload();
          } catch (error) {
            console.error('[Account deletion] Account delete failed:', error);
            let message = String(error && error.message || error || 'Account delete failed.');
            if (error && (error.code === 'auth/invalid-credential' || error.code === 'auth/wrong-password' || error.code === 'auth/invalid-login-credentials')) {
              message = 'Password সঠিক নয়। আবার দিন, অথবা Forgot password দিয়ে reset link পাঠান।';
            } else if (error && error.code === 'auth/requires-recent-login') {
              message = 'Password verification complete হয়নি। আবার password দিয়ে চেষ্টা করুন।';
            } else if (error && /auth\/network-request-failed/.test(String(error.code || ''))) {
              message = 'Network সমস্যা হয়েছে। Internet check করে আবার চেষ্টা করুন।';
            }
            setDeleteStatus(message, true);
            confirmButton.disabled = false;
            if (passwordInput) passwordInput.disabled = false;
            if (resetButton) resetButton.disabled = false;
            confirmButton.textContent = hasEmailPassword ? 'Verify password & delete account' : 'Verify with Google & delete account';
            passwordInput?.focus();
          }
        });
        passwordInput?.focus();
    });
    overlay.querySelector('[data-account-delete-cancel]').focus();
};


/* Exam timing + student XP/points foundation.
   Existing question data and scoring rules remain authoritative. */
(() => {
  'use strict';
  const app = window.app;
  if (!app || app.__examProgressFoundation) return;
  app.__examProgressFoundation = true;
  const accountKey = () => typeof app.getScopedLocalStorageKey === 'function'
    ? app.getScopedLocalStorageKey('med_account_progress_v1')
    : 'med_account_progress_v1_' + (app.authUser?.uid || 'guest-pending');
  const PENDING_PB_DELAY_MS = 2 * 60 * 60 * 1000;
  const pendingPBTotal = progress => (Array.isArray(progress.pendingPBEntries) ? progress.pendingPBEntries : []).reduce((sum, entry) => sum + Math.max(0, Number(entry.amount) || 0), 0);
  const readProgress = () => {
    try {
      const data = JSON.parse(localStorage.getItem(accountKey()) || '{}');
      const xp = Math.max(0, Number(data.xp ?? data.performanceBonus) || 0);
      return { ...data, rankPoints: Math.max(0, Number(data.rankPoints) || 0), pendingPBEntries: Array.isArray(data.pendingPBEntries) ? data.pendingPBEntries.filter(entry => Number(entry?.amount) > 0 && Number.isFinite(Number(entry?.convertsAt))).map(entry => ({ id: String(entry.id || ''), amount: Math.floor(Number(entry.amount)), earnedAt: Number(entry.earnedAt) || 0, convertsAt: Number(entry.convertsAt) })) : [], pendingPB: 0, xp, performanceBonus: xp, completedExams: Math.max(0, Number(data.completedExams) || 0), streak: Math.max(0, Number(data.streak) || 0), lastExamDate: String(data.lastExamDate || ''), lastStreakActivityDate: String(data.lastStreakActivityDate || ''), highestStreak: Math.max(0, Number(data.highestStreak || data.maxStreak) || 0), streakActivityDates: Array.isArray(data.streakActivityDates) ? Array.from(new Set(data.streakActivityDates.map(String).filter(value => /^\d{4}-\d{2}-\d{2}$/.test(value)))).slice(-366) : [], streakSyncPending: !!data.streakSyncPending, rewarded: Array.isArray(data.rewarded) ? data.rewarded : [] };
    } catch (_) { return {rankPoints:0,pendingPBEntries:[],pendingPB:0,xp:0,performanceBonus:0,completedExams:0,streak:0,lastExamDate:'',lastStreakActivityDate:'',highestStreak:0,streakActivityDates:[],streakSyncPending:false,rewarded:[]}; }
  };
  const saveProgress = data => {
    data.rankPoints = Math.max(0, Number(data.rankPoints) || 0);
    data.pendingPBEntries = Array.isArray(data.pendingPBEntries) ? data.pendingPBEntries : [];
    data.xp = Math.max(0, Number(data.xp ?? data.performanceBonus) || 0);
    // Legacy compatibility only; account levels now use XP.
    data.performanceBonus = data.xp;
    localStorage.setItem(accountKey(), JSON.stringify(data));
  };
  function consumePendingPB(progress, amount) {
    let remaining = amount;
    const next = [];
    const entries = (Array.isArray(progress.pendingPBEntries) ? progress.pendingPBEntries : []).slice().sort((a, b) => Number(a.earnedAt || 0) - Number(b.earnedAt || 0));
    for (const entry of entries) {
      const available = Math.max(0, Number(entry.amount) || 0);
      const used = Math.min(available, remaining);
      remaining -= used;
      if (available > used) next.push({ ...entry, amount: available - used });
    }
    if (remaining > 0) return false;
    progress.pendingPBEntries = next;
    return true;
  }
  function syncRankProgress(progress, reason = 'progress') {
    // The Google Sheets API is authoritative for the global leaderboard.
    // Local learning-progress events never write Firebase leaderboard documents.
    document.dispatchEvent(new CustomEvent('student-progress-updated', {
      detail: { ...progress, pendingPB: pendingPBTotal(progress), source: reason || 'local-progress' }
    }));
  }
    function settleDuePB(progress, now = Date.now()) {
    const entries = Array.isArray(progress.pendingPBEntries) ? progress.pendingPBEntries : [];
    let converted = 0;
    const pending = [];
    entries.forEach(entry => {
      const amount = Math.max(0, Number(entry.amount) || 0);
      if (amount && Number(entry.convertsAt) <= now) converted += amount;
      else if (amount) pending.push(entry);
    });
    progress.pendingPBEntries = pending;
    if (converted) progress.rankPoints += converted;
    return converted;
  }
  const roundRequirementToFive = value => Math.max(5, Math.round(Number(value || 0) / 5) * 5);
  const requiredXPForLevel = level => {
    const currentLevel = Math.max(1, Math.floor(Number(level) || 1));
    const base = currentLevel * 500;
    return roundRequirementToFive(currentLevel === 1 ? base : base * 1.3);
  };
  const getPerformanceLevelProgress = totalXP => {
    let remaining = Math.max(0, Number(totalXP) || 0);
    let level = 1, guard = 0, required = requiredXPForLevel(level);
    while (remaining >= required && guard < 1000) {
      remaining -= required;
      level++;
      guard++;
      required = requiredXPForLevel(level);
    }
    return { level, required, remaining, toNext: Math.max(0, required - remaining), percent: required > 0 ? Math.min(100, Math.round(remaining / required * 100)) : 100 };
  };
  app.getPerformanceLevelProgress = getPerformanceLevelProgress;
  app.settlePendingPB = function(now = Date.now()) {
    const progress = readProgress();
    const converted = settleDuePB(progress, now);
    if (!converted) return { ok: true, convertedPB: 0, rankPoints: progress.rankPoints, pendingPB: pendingPBTotal(progress) };
    saveProgress(progress);
    syncRankProgress(progress, 'Automatic PB-to-RP conversion');
    document.dispatchEvent(new CustomEvent('student-progress-updated', {
      detail: { ...progress, pendingPB: pendingPBTotal(progress), autoConversion: { pb: converted, rp: converted } }
    }));
    return { ok: true, convertedPB: converted, rankPoints: progress.rankPoints, pendingPB: pendingPBTotal(progress) };
  };
  app.getAccountProgress = () => {
    app.settlePendingPB();
    const progress = readProgress();
    progress.pendingPB = pendingPBTotal(progress);
    return { ...progress };
  };
  // Daily streak tracks a student's visit/activity on the site, not only exam submissions.
  // The date and streak are written locally first, so offline visits are never lost.
  function dhakaDate(offsetDays = 0) {
    const date = new Date(Date.now() + offsetDays * 86400000);
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(date);
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return values.year + '-' + values.month + '-' + values.day;
  }
  app.recordDailyStreakActivity = function() {
    const progress = readProgress();
    const today = dhakaDate();
    const yesterday = dhakaDate(-1);
    const previousDate = String(progress.lastStreakActivityDate || progress.lastExamDate || '');
    if (previousDate !== today) {
      if (previousDate === yesterday) progress.streak = Math.max(0, Number(progress.streak) || 0) + 1;
      else progress.streak = 1;
      progress.lastStreakActivityDate = today;
      progress.streakActivityDates = Array.isArray(progress.streakActivityDates) ? progress.streakActivityDates : [];
      if (!progress.streakActivityDates.includes(today)) progress.streakActivityDates.push(today);
      progress.streakActivityDates = Array.from(new Set(progress.streakActivityDates)).sort().slice(-366);
      progress.highestStreak = Math.max(
        Number(progress.highestStreak || progress.maxStreak) || 0,
        Number(progress.streak) || 0
      );
      progress.streakSyncPending = true;
      saveProgress(progress);
      syncRankProgress(progress, 'daily-streak-activity');
    } else {
      progress.streakActivityDates = Array.isArray(progress.streakActivityDates) ? progress.streakActivityDates : [];
      const needsHistorySync = !progress.lastStreakActivityDate || !progress.streakActivityDates.includes(today);
      if (!progress.streakActivityDates.includes(today)) {
        progress.streakActivityDates.push(today);
        progress.streakActivityDates = Array.from(new Set(progress.streakActivityDates)).sort().slice(-366);
      }
      if (!progress.lastStreakActivityDate) progress.lastStreakActivityDate = today;
      // A legacy lastExamDate can equal today before the daily-visit tracker stores this date.
      // Queue one idempotent sync without incrementing the streak.
      if (needsHistorySync) progress.streakSyncPending = true;
      progress.highestStreak = Math.max(Number(progress.highestStreak || progress.maxStreak) || 0, Number(progress.streak) || 0);
      saveProgress(progress);
    }
    return { streak: Math.max(0, Number(progress.streak) || 0), lastStreakActivityDate: String(progress.lastStreakActivityDate || today), highestStreak: Math.max(0, Number(progress.highestStreak || progress.maxStreak) || 0), pending: !!progress.streakSyncPending };
  };
  function trackDailyVisit() {
    if (REGISTERED_ACCOUNT_REQUIRED) {
      if (!app.authUser || app.authUser.isAnonymous === true) return;
    } else {
      let hasGuestAccount = false;
      try { hasGuestAccount = !!localStorage.getItem('med_sheet_guest_token_v1'); } catch (_) {}
      if (!app.authUser && !hasGuestAccount) return;
    }
    try { app.recordDailyStreakActivity(); } catch (_) {}
  }
  // Track on page entry and when returning to the site on a later day.
  trackDailyVisit();
  window.addEventListener('student-auth-state-resolved', trackDailyVisit);
  window.addEventListener('student-profile-loaded', trackDailyVisit);
  document.addEventListener('visibilitychange', function() {
    if (!document.hidden) trackDailyVisit();
  });
  function getConvertibleProgress() {
    app.settlePendingPB();
    return readProgress();
  }
  app.convertPBToXP = function(amount) {
    const pointsToConvert = Math.floor(Number(amount));
    if (!Number.isFinite(pointsToConvert) || pointsToConvert <= 0) return { ok: false, message: 'Enter a whole PB amount greater than zero.' };
    const progress = getConvertibleProgress();
    if (pointsToConvert > pendingPBTotal(progress)) return { ok: false, message: 'You do not have enough exam-earned PB available to convert.' };
    if (!consumePendingPB(progress, pointsToConvert)) return { ok: false, message: 'Unable to use the selected pending PB.' };
    progress.xp += pointsToConvert * 2;
    progress.performanceBonus = progress.xp;
    saveProgress(progress);
    syncRankProgress(progress, 'PB-to-XP conversion');
    document.dispatchEvent(new CustomEvent('student-progress-updated', {
      detail: { ...progress, pendingPB: pendingPBTotal(progress), conversion: { pb: pointsToConvert, xp: pointsToConvert * 2 } }
    }));
    return { ok: true, convertedPB: pointsToConvert, earnedXP: pointsToConvert * 2, rankPoints: progress.rankPoints, pendingPB: pendingPBTotal(progress), xp: progress.xp };
  };
  app.convertPBToRP = function(amount) {
    const pointsToConvert = Math.floor(Number(amount));
    if (!Number.isFinite(pointsToConvert) || pointsToConvert <= 0) return { ok: false, message: 'Enter a whole PB amount greater than zero.' };
    const progress = getConvertibleProgress();
    if (pointsToConvert > pendingPBTotal(progress)) return { ok: false, message: 'You do not have enough exam-earned PB available; it converts to RP after two hours.' };
    if (!consumePendingPB(progress, pointsToConvert)) return { ok: false, message: 'Unable to use the selected pending PB.' };
    progress.rankPoints += pointsToConvert;
    saveProgress(progress);
    syncRankProgress(progress, 'Manual PB-to-RP conversion');
    document.dispatchEvent(new CustomEvent('student-progress-updated', {
      detail: { ...progress, pendingPB: pendingPBTotal(progress), conversion: { pb: pointsToConvert, rp: pointsToConvert } }
    }));
    return { ok: true, convertedPB: pointsToConvert, earnedRP: pointsToConvert, rankPoints: progress.rankPoints, pendingPB: pendingPBTotal(progress) };
  };
  // The tab can mature PB while open; opening/returning to the page also settles overdue entries.
  const settlePBNow = () => app.settlePendingPB();
  window.addEventListener('load', settlePBNow);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) settlePBNow(); });
  window.setInterval(settlePBNow, 30000);
  const calculateExamReward = (state, correct) => {
    const totalQuestions = Array.isArray(state?.questions) ? state.questions.length : 0;
    const correctCount = Math.max(0, Math.min(totalQuestions, Math.floor(Number(correct) || 0)));
    const wrongCount = Math.max(0, Math.floor(Number(state?.wrongCount ?? state?.wrong) || 0));
    const finalScore = Math.max(0, correctCount - wrongCount * 0.25);
    const baseRankPoints = Math.max(0, Math.round(finalScore * 5));
    const baseXP = Math.max(0, Math.round(finalScore * 8));
    // The first 40% earns no PB; only score beyond that threshold is weighted.
    const tiers = [
      { upTo: totalQuestions * 0.50, multiplier: 2 },
      { upTo: totalQuestions * 0.60, multiplier: 3 },
      { upTo: totalQuestions * 0.70, multiplier: 4 },
      { upTo: totalQuestions * 0.79, multiplier: 5 },
      { upTo: totalQuestions, multiplier: 6 }
    ];
    let weightedScore = 0;
    if (totalQuestions >= 30) {
      let previousLimit = totalQuestions * 0.40;
      for (const tier of tiers) {
        weightedScore += Math.max(0, Math.min(finalScore, tier.upTo) - previousLimit) * tier.multiplier;
        previousLimit = tier.upTo;
      }
    }
    const weightedBonusPB = Math.round(weightedScore);
    return { rankPoints: baseRankPoints, xp: baseXP, pb: weightedBonusPB, hasWeightedExamRule: totalQuestions >= 30 };
  };
  const durationFor = (count, ratio = 0.5) => Math.max(1, Math.round(Number(count || 0) * ratio));
  const modelCounts = [20, 30, 50, 75, 100];
  const modelNoteText = count => 'Model Test: ' + count + ' marks · ' + count + ' questions · ' + durationFor(count, 0.6) + ' minutes (automatic) · Source: selected admission category';
  const originalSetSetupQuestions = app.setSetupQuestions.bind(app);
  app.setSetupQuestions = function(count) {
    originalSetSetupQuestions(count);
    if (this.setup.mode === 'model') {
      const selectedCount = modelCounts.includes(Number(count)) ? Number(count) : 50;
      this.setup.questionsCount = selectedCount;
      this.setup.durationMins = durationFor(selectedCount, 0.6);
      this.setup.examCategory = this.setup.examCategory || 'both';
      this.setup.subject = 'all';
      const subjectSelect = document.getElementById('setup-subject');
      if (subjectSelect) subjectSelect.value = 'all';
      const yearSelect = document.getElementById('setup-year');
      if (yearSelect) yearSelect.value = 'all';
      const note = document.getElementById('model-test-fixed-note');
      if (note) note.textContent = modelNoteText(selectedCount);
      this.updateSetupUI();
    }
  };
  const originalSetSetupMode = app.setSetupMode.bind(app);
  app.setSetupMode = function(mode) {
    originalSetSetupMode(mode);
    const durationArea = document.querySelector('#view-setup .time-btn')?.closest('.space-y-2');
    const modeArea = document.getElementById('setup-mode-options');
    const subjectArea = document.getElementById('setup-subject-area');
    const yearArea = document.getElementById('setup-year-area');
    const title = document.getElementById('setup-title');
    const subtitle = document.getElementById('setup-subtitle');
    const countLabel = document.getElementById('setup-question-count-label');
    const note = document.getElementById('model-test-fixed-note');
    const modelCategoryArea = document.getElementById('model-category-area');
    const modelCategorySelect = document.getElementById('setup-model-category');
    if (modelCategoryArea) modelCategoryArea.classList.toggle('hidden', mode !== 'model');
    if (modelCategorySelect) modelCategorySelect.value = this.setup.examCategory || 'both';
    if (modeArea) modeArea.classList.toggle('hidden', mode === 'model');
    if (subjectArea) subjectArea.classList.toggle('hidden', mode === 'model');
    if (yearArea) yearArea.classList.toggle('hidden', mode === 'model');
    if (durationArea) durationArea.classList.toggle('hidden', mode === 'model');
    if (title) title.textContent = mode === 'model' ? 'Model Test Setup' : 'পরীক্ষার সেটআপ নির্বাচন করুন';
    if (subtitle) subtitle.textContent = mode === 'model'
      ? 'Question Bank-এর সব প্রশ্ন থেকে নির্ধারিত মার্কস অনুযায়ী পরীক্ষা দিন। সময় স্বয়ংক্রিয়ভাবে নির্ধারিত হবে।'
      : 'আপনার পছন্দমতো বিষয়, প্রশ্ন সংখ্যা এবং সময় নির্ধারণ করুন';
    if (countLabel) countLabel.textContent = mode === 'model' ? 'মার্কস / প্রশ্নের সংখ্যা' : 'প্রশ্নের সংখ্যা';
    document.querySelectorAll('.q-count-btn').forEach(btn => {
      btn.classList.toggle('hidden', mode === 'model' && !modelCounts.includes(Number(btn.textContent.trim())));
    });
    if (note) {
      note.classList.toggle('hidden', mode !== 'model');
      if (mode === 'model') {
        this.setup.examCategory = this.setup.examCategory || 'both';
        this.setup.questionsCount = modelCounts.includes(Number(this.setup.questionsCount)) ? Number(this.setup.questionsCount) : 50;
        this.setup.subject = 'all';
        this.setup.durationMins = durationFor(this.setup.questionsCount, 0.6);
        const subjectSelect = document.getElementById('setup-subject');
        if (subjectSelect) subjectSelect.value = 'all';
        const yearSelect = document.getElementById('setup-year');
        if (yearSelect) yearSelect.value = 'all';
        note.textContent = modelNoteText(this.setup.questionsCount);
      }
    }
  };
  const originalPrepare = app.prepareExamFromSetup.bind(app);
  app.prepareExamFromSetup = function() {
    if (this.setup.mode === 'model') {
      this.setup.questionsCount = modelCounts.includes(Number(this.setup.questionsCount)) ? Number(this.setup.questionsCount) : 50;
      this.setup.examCategory = this.setup.examCategory || 'both';
      this.setup.subject = 'all';
      const subjectSelect = document.getElementById('setup-subject');
      if (subjectSelect) subjectSelect.value = 'all';
      const yearSelect = document.getElementById('setup-year');
      if (yearSelect) yearSelect.value = 'all';
      this.setup.durationMins = durationFor(this.setup.questionsCount, 0.6);
    } else if (this.setup.mode === 'random') {
      this.setup.durationMins = durationFor(this.setup.questionsCount);
    }
    return originalPrepare();
  };
  const originalSubmitExamForProgress = app.submitExam.bind(app);
  app.submitExam = function(autoSubmitted = false) {
    const state = this.examState;
    if (!state || state.submitted) return originalSubmitExamForProgress(autoSubmitted);
    const attemptId = String(state.startedAt || Date.now());
    const progress = readProgress();
    const alreadyTracked = progress.rewarded.includes(attemptId);
    const result = originalSubmitExamForProgress(autoSubmitted);
    if (!alreadyTracked && state.submitted) {
      // Record learning activity locally, but do not award XP/RP here.
      // Medical XP/RP are authoritative in the separate Google Sheets API.
      const now = new Date();
      progress.completedExams = Math.max(0, Number(progress.completedExams) || 0) + 1;
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
      const yesterday = new Date(Date.now() - 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
      if (progress.lastExamDate !== today) {
        progress.streak = progress.lastExamDate === yesterday ? Math.max(0, Number(progress.streak) || 0) + 1 : 1;
        progress.lastExamDate = today;
      }
      // Preserve the best consecutive-day streak for this account.
      progress.highestStreak = Math.max(
        Math.max(0, Number(progress.highestStreak || progress.maxStreak) || 0),
        Math.max(0, Number(progress.streak) || 0)
      );
      // Prevent the previous browser-only PB->RP conversion system from adding
      // a second reward balance beside the Medical API.
      progress.pendingPBEntries = [];
      progress.pendingPB = 0;
      progress.rewarded.push(attemptId);
      if (progress.rewarded.length > 500) progress.rewarded = progress.rewarded.slice(-500);
      saveProgress(progress);
      document.dispatchEvent(new CustomEvent('student-progress-updated', {
        detail: { ...progress, pendingPB: 0, source: 'medical-exam-completed' }
      }));
    }
    return result;
  };
  window.addEventListener('load', () => {
    const note = document.getElementById('model-test-fixed-note');
    if (note && app.setup?.mode === 'model') {
      note.classList.remove('hidden');
      note.textContent = modelNoteText(app.setup.questionsCount);
    }
  });
})();
