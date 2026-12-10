import React, { createContext, useContext, useState, useEffect } from 'react';
import { 
  API_URL, 
  depositFundsApi, 
  connectWalletApi,
  rotateWalletApi,
  withdrawFundsApi,
  setAccessToken, 
  silentRefresh, 
  fetchMe, 
  authFetch, 
  registerAuthFailureHandler 
} from '../api';
import { toMinor, fromMinor, formatMoney } from '../utils/money';

export type PlanType = 'FREE' | 'PREMIUM' | 'PREMIUM_PLUS';
export type OperatingMode = 'TEST' | 'LIVE';

export interface PlanConfig {
  name: string;
  price: number;
  maxCustomAgents: number;
  maxPlatformAgents: number;
  dailyTradesLimit: number | 'UNLIMITED';
  maxMonetizedAgents: number;
  creatorFeeSharePercent: number;
  canCreateAgents: boolean;
  canAccessMonetizedAgents: boolean;
  hasAds: boolean;
  description: string;
}

export const PLAN_CONFIGS: Record<PlanType, PlanConfig> = {
  FREE: {
    name: 'Free Plan',
    price: 0,
    maxCustomAgents: 0,
    maxPlatformAgents: 1,
    dailyTradesLimit: 2,
    maxMonetizedAgents: 0,
    creatorFeeSharePercent: 0,
    canCreateAgents: false,
    canAccessMonetizedAgents: true,
    hasAds: true,
    description: 'Explore automated trading with 1 platform agent and up to 2 trades/day. Ad-supported.',
  },
  PREMIUM: {
    name: 'Premium Plan',
    price: 40,
    maxCustomAgents: 3,
    maxPlatformAgents: 3,
    dailyTradesLimit: 'UNLIMITED',
    maxMonetizedAgents: 1,
    creatorFeeSharePercent: 30,
    canCreateAgents: true,
    canAccessMonetizedAgents: true,
    hasAds: false,
    description: 'Create up to 3 agents, configure custom strategies, and monetize 1 agent with 30% fee share.',
  },
  PREMIUM_PLUS: {
    name: 'Premium Plus Plan',
    price: 100,
    maxCustomAgents: 5,
    maxPlatformAgents: 5,
    dailyTradesLimit: 2, // 2 trades per day per agent
    maxMonetizedAgents: 3,
    creatorFeeSharePercent: 30,
    canCreateAgents: true,
    canAccessMonetizedAgents: true,
    hasAds: false,
    description: 'Create up to 5 agents (2 trades/day/agent) and monetize up to 3 agents distributed to Free users.',
  },
};

export interface UserProfile {
  id?: string;
  name: string;
  email: string;
  role?: 'USER' | 'ADMIN';
  plan: PlanType;
  mode: OperatingMode;
  testBalance: number;
  liveBalance: number;
  walletBalance: number;
  tradesToday: number;
  creatorEarnings: number;
  monetizedAgentsCount: number;
  walletAddress?: string;
  walletStatus?: string;
  isWalletUnrecoverable?: boolean;
  createdAt?: string;
}

export interface FeeCalculation {
  feePercent: number;
  feeAmount: number;
  netAmount: number;
}

export interface AuthContextType {
  isAuthenticated: boolean;
  isHydrating: boolean;
  user: UserProfile;
  planConfig: PlanConfig;
  showSimulationModal: boolean;
  setShowSimulationModal: (show: boolean) => void;
  login: (userData?: Partial<UserProfile>) => void;
  signupApi: (data: { name: string; email: string; password?: string; plan: PlanType }) => Promise<{ success: boolean; error?: string }>;
  loginApi: (data: { email: string; password?: string }) => Promise<{ success: boolean; error?: string }>;
  logout: () => void;
  setMode: (mode: OperatingMode) => Promise<void>;
  setPlan: (plan: PlanType) => void;
  calculateWithdrawalFee: (amount: number) => FeeCalculation;
  calculateTransactionFee: (amount: number) => FeeCalculation;
  executeWithdrawal: (
    amount: number,
    destinationAddress?: string,
    idempotencyKey?: string,
    password?: string,
  ) => Promise<{ success: boolean; message: string; fee?: number; net?: number; status?: string; txHash?: string }>;
  recordTrade: () => { allowed: boolean; message?: string };
  resetTestBalance: (amount?: number) => void;
  fundModalOpen: boolean;
  setFundModalOpen: (open: boolean) => void;
  deployModalOpen: boolean;
  setDeployModalOpen: (open: boolean) => void;
  selectedAgentForDeployment: any;
  setSelectedAgentForDeployment: (agent: any) => void;
  depositFunds: (amount: number, txHash?: string) => Promise<{ success: boolean; message: string; newBalance: number }>;
  connectWallet: (address: string) => Promise<{ success: boolean; error?: string }>;
  rotateWallet: () => Promise<{ success: boolean; walletAddress?: string; error?: string }>;
  refreshUser: () => Promise<void>;
}

const DEFAULT_USER: UserProfile = {
  id: '',
  name: 'Trading Operator',
  email: 'operator@kore.markets',
  role: 'USER',
  plan: 'FREE',
  mode: 'TEST',
  testBalance: 10000.00,
  liveBalance: 0.00,
  walletBalance: 10000.00,
  tradesToday: 0,
  creatorEarnings: 0.00,
  monetizedAgentsCount: 0,
};

export function calculateWithdrawalFee(amount: number): FeeCalculation {
  if (amount <= 0) return { feePercent: 0, feeAmount: 0, netAmount: 0 };
  let feePercent = 0.05; // 5% for up to $100
  if (amount > 1000) {
    feePercent = 0.02; // 2% above $1,000
  } else if (amount > 100) {
    feePercent = 0.03; // 3% above $100 to $1,000
  } else {
    feePercent = 0.05;
  }
  const feeAmount = fromMinor(toMinor(amount * feePercent));
  const netAmount = fromMinor(toMinor(amount - feeAmount));
  return { feePercent: Math.round(feePercent * 1e3) / 10, feeAmount, netAmount };
}

export function calculateTransactionFee(amount: number): FeeCalculation {
  if (amount <= 0) return { feePercent: 0, feeAmount: 0, netAmount: 0 };
  const feePercent = 0.005; // 0.5% flat
  const feeAmount = fromMinor(toMinor(amount * feePercent));
  const netAmount = fromMinor(toMinor(amount - feeAmount));
  return { feePercent: 0.5, feeAmount, netAmount };
}

export const AuthContext = createContext<AuthContextType>({
  isAuthenticated: false,
  isHydrating: true,
  user: DEFAULT_USER,
  planConfig: PLAN_CONFIGS.PREMIUM,
  showSimulationModal: false,
  setShowSimulationModal: () => {},
  login: () => {},
  signupApi: async () => ({ success: false }),
  loginApi: async () => ({ success: false }),
  logout: () => {},
  setMode: async () => {},
  setPlan: () => {},
  calculateWithdrawalFee,
  calculateTransactionFee,
  executeWithdrawal: async () => ({ success: false, message: '', fee: 0, net: 0 }),
  recordTrade: () => ({ allowed: true }),
  resetTestBalance: () => {},
  fundModalOpen: false,
  setFundModalOpen: () => {},
  deployModalOpen: false,
  setDeployModalOpen: () => {},
  selectedAgentForDeployment: null,
  setSelectedAgentForDeployment: () => {},
  depositFunds: async () => ({ success: true, message: '', newBalance: 10000 }),
  connectWallet: async () => ({ success: false }),
  rotateWallet: async () => ({ success: false }),
  refreshUser: async () => {},
});

const SIMULATION_MODAL_SHOWN_KEY = 'kore_simulation_onboarded_v1';
export const USER_STORAGE_KEY = 'kore_user';
export const MODE_STORAGE_KEY = 'kore_mode';
export const SESSION_STORAGE_KEY = 'kore_session';

function loadStoredUser(): { user: UserProfile; isAuthenticated: boolean } {
  try {
    const raw = localStorage.getItem(USER_STORAGE_KEY) || sessionStorage.getItem(USER_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && parsed.id) {
        return {
          user: { ...DEFAULT_USER, ...parsed },
          isAuthenticated: true,
        };
      }
    }
  } catch {}
  return { user: DEFAULT_USER, isAuthenticated: false };
}

function persistUserState(user: UserProfile | null) {
  try {
    if (user && user.id) {
      const serializableUser = {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role || 'USER',
        plan: user.plan,
        mode: user.mode,
        testBalance: user.testBalance,
        liveBalance: user.liveBalance,
        walletBalance: user.walletBalance,
        tradesToday: user.tradesToday,
        creatorEarnings: user.creatorEarnings,
        monetizedAgentsCount: user.monetizedAgentsCount,
        walletAddress: user.walletAddress,
        createdAt: user.createdAt,
      };
      localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(serializableUser));
      localStorage.setItem(MODE_STORAGE_KEY, user.mode);
      sessionStorage.setItem(USER_STORAGE_KEY, JSON.stringify(serializableUser));
      sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({
        authenticated: true,
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role || 'USER',
        plan: user.plan,
        mode: user.mode,
        walletBalance: user.walletBalance,
        updatedAt: new Date().toISOString(),
      }));
    } else {
      localStorage.removeItem(USER_STORAGE_KEY);
      localStorage.removeItem(MODE_STORAGE_KEY);
      sessionStorage.removeItem(USER_STORAGE_KEY);
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
    }
  } catch {}
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const initial = loadStoredUser();
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(initial.isAuthenticated);
  const [isHydrating, setIsHydrating] = useState<boolean>(!initial.isAuthenticated);
  const [user, setUser] = useState<UserProfile>(initial.user);
  const [showSimulationModal, setShowSimulationModal] = useState<boolean>(false);
  const [fundModalOpen, setFundModalOpen] = useState<boolean>(false);
  const [deployModalOpen, setDeployModalOpen] = useState<boolean>(false);
  const [selectedAgentForDeployment, setSelectedAgentForDeployment] = useState<any>(null);

  // Keep storage in sync with user state
  useEffect(() => {
    if (user && user.id) {
      persistUserState(user);
    }
  }, [user]);

  // Boot hydration from /auth/me
  useEffect(() => {
    registerAuthFailureHandler(() => {
      persistUserState(null);
      setIsAuthenticated(false);
      setUser(DEFAULT_USER);
    });

    let isMounted = true;
    async function hydrateAuth() {
      try {
        const token = await silentRefresh();
        if (token) {
          const meRes = await fetchMe();
          const me = meRes?.user || meRes;
          if (isMounted && me) {
            const mode = (me.mode as OperatingMode) || 'TEST';
            const testBal = typeof me.testBalanceMinor === 'number'
              ? me.testBalanceMinor / 100
              : (typeof me.testBalance === 'number' ? me.testBalance : 10000.0);
            const liveBal = typeof me.liveBalanceMinor === 'number'
              ? me.liveBalanceMinor / 100
              : (typeof me.liveBalance === 'number' ? me.liveBalance : 0.0);
            const syncedUser: UserProfile = {
              id: me.id,
              name: me.name,
              email: me.email,
              role: (me.role as 'USER' | 'ADMIN') || 'USER',
              plan: (me.plan as PlanType) || 'FREE',
              mode,
              testBalance: testBal,
              liveBalance: liveBal,
              walletBalance: mode === 'LIVE' ? liveBal : testBal,
              tradesToday: me.tradesToday ?? 0,
              creatorEarnings: me.creatorEarnings ?? 0.0,
              monetizedAgentsCount: me.monetizedAgentsCount ?? 0,
              createdAt: me.createdAt,
              walletAddress: me.walletAddress,
            };
            setUser(syncedUser);
            persistUserState(syncedUser);
            setIsAuthenticated(true);
          }
        }
      } catch {
        if (isMounted) {
          persistUserState(null);
          setIsAuthenticated(false);
          setUser(DEFAULT_USER);
        }
      } finally {
        if (isMounted) {
          setIsHydrating(false);
        }
      }
    }

    hydrateAuth();

    return () => {
      isMounted = false;
    };
  }, []);

  const depositFunds = async (amount: number, txHash?: string) => {
    if (amount <= 0) {
      return { success: false, message: 'Invalid deposit amount.', newBalance: user.walletBalance };
    }

    let updatedBalance = 0;
    if (user.id) {
      try {
        const res = await depositFundsApi(user.id, {
          amount,
          mode: user.mode,
          txHash,
        });
        if (res.success) {
          updatedBalance = user.mode === 'LIVE' ? res.liveBalance : res.testBalance;
        }
      } catch (err) {
        console.warn('Backend deposit call failed, updating local balance:', err);
      }
    }

    const amountMinor = toMinor(amount);
    if (!updatedBalance) {
      updatedBalance = user.mode === 'LIVE' 
        ? user.liveBalance + amountMinor
        : user.testBalance + amountMinor;
    }

    setUser(prev => {
      if (prev.mode === 'LIVE') {
        const nextLive = prev.liveBalance + amountMinor;
        return { ...prev, liveBalance: nextLive, walletBalance: nextLive };
      } else {
        const nextTest = prev.testBalance + amountMinor;
        return { ...prev, testBalance: nextTest, walletBalance: nextTest };
      }
    });

    return {
      success: true,
      message: `Successfully deposited ${formatMoney(amountMinor)} ${user.mode === 'LIVE' ? 'real USDC' : 'testnet USDC'}.`,
      newBalance: updatedBalance,
    };
  };

  const setMode = async (newMode: OperatingMode) => {
    setUser(prev => {
      const activeBal = newMode === 'LIVE' ? prev.liveBalance : prev.testBalance;
      return {
        ...prev,
        mode: newMode,
        walletBalance: activeBal,
      };
    });

    if (user.id) {
      try {
        await authFetch(`${API_URL}/users/${user.id}/mode`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: newMode }),
        });
      } catch (err) {
        console.warn('Failed to persist mode to server:', err);
      }
    }
  };

  const login = (userData?: Partial<UserProfile>) => {
    setIsAuthenticated(true);
    if (userData) {
      setUser(prev => {
        const mode = userData.mode || prev.mode || 'TEST';
        const testBal = userData.testBalance ?? prev.testBalance ?? 10000.0;
        const liveBal = userData.liveBalance ?? prev.liveBalance ?? 0.0;
        return {
          ...prev,
          ...userData,
          mode,
          testBalance: testBal,
          liveBalance: liveBal,
          walletBalance: mode === 'LIVE' ? liveBal : testBal,
        };
      });
    }

    // Trigger simulation modal on first onboarding or login if in test mode
    try {
      const shown = localStorage.getItem(SIMULATION_MODAL_SHOWN_KEY);
      if (!shown) {
        setShowSimulationModal(true);
        localStorage.setItem(SIMULATION_MODAL_SHOWN_KEY, 'true');
      }
    } catch {
      setShowSimulationModal(true);
    }
  };

  const signupApi = async (data: { name: string; email: string; password?: string; plan: PlanType }) => {
    try {
      const res = await fetch(`${API_URL}/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(data),
      });
      const resData = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { success: false, error: resData.message || 'Signup failed' };
      }
      
      if (resData.accessToken) {
        setAccessToken(resData.accessToken);
      }

      const u = resData.user;
      login({
        id: u.id,
        name: u.name,
        email: u.email,
        role: (u.role as 'USER' | 'ADMIN') || 'USER',
        plan: (u.plan as PlanType) || 'FREE',
        mode: (u.mode as OperatingMode) || 'TEST',
        testBalance: u.testBalance ?? 10000.0,
        liveBalance: u.liveBalance ?? 0.0,
        walletBalance: (u.mode === 'LIVE' ? u.liveBalance : u.testBalance) ?? 10000.0,
        tradesToday: u.tradesToday ?? 0,
        creatorEarnings: u.creatorEarnings ?? 0.0,
        createdAt: u.createdAt,
        walletAddress: u.walletAddress,
      });

      // Always show simulation popup upon fresh signup
      setShowSimulationModal(true);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message || 'Server connection error' };
    }
  };

  const loginApi = async (data: { email: string; password?: string }) => {
    try {
      const res = await fetch(`${API_URL}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(data),
      });
      const resData = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { success: false, error: resData.message || 'Login failed' };
      }

      if (resData.accessToken) {
        setAccessToken(resData.accessToken);
      }

      const u = resData.user;
      login({
        id: u.id,
        name: u.name,
        email: u.email,
        role: (u.role as 'USER' | 'ADMIN') || 'USER',
        plan: (u.plan as PlanType) || 'FREE',
        mode: (u.mode as OperatingMode) || 'TEST',
        testBalance: u.testBalance ?? 10000.0,
        liveBalance: u.liveBalance ?? 0.0,
        walletBalance: (u.mode === 'LIVE' ? u.liveBalance : u.testBalance) ?? 10000.0,
        tradesToday: u.tradesToday ?? 0,
        creatorEarnings: u.creatorEarnings ?? 0.0,
        createdAt: u.createdAt,
        walletAddress: u.walletAddress,
      });

      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message || 'Server connection error' };
    }
  };

  const logout = async () => {
    try {
      await fetch(`${API_URL}/auth/logout`, {
        method: 'POST',
        credentials: 'include',
      });
    } catch {}
    setAccessToken(null);
    persistUserState(null);
    setIsAuthenticated(false);
    setUser(DEFAULT_USER);
  };

  const setPlan = (plan: PlanType) => {
    setUser(prev => ({ ...prev, plan }));
  };

  const resetTestBalance = (amount = 10000.0) => {
    setUser(prev => ({
      ...prev,
      testBalance: amount,
      walletBalance: prev.mode === 'TEST' ? amount : prev.liveBalance,
    }));
  };

  const executeWithdrawal = async (amount: number, destinationAddress?: string, idempotencyKey?: string, password?: string) => {
    if (amount <= 0) {
      return { success: false, message: 'Invalid withdrawal amount.', fee: 0, net: 0 };
    }
    const currentBalance = user.mode === 'LIVE' ? user.liveBalance : user.testBalance;
    if (amount > currentBalance) {
      return { success: false, message: 'Insufficient balance.', fee: 0, net: 0 };
    }

    if (!user.id) {
      return { success: false, message: 'User not authenticated. Please log in to withdraw.', fee: 0, net: 0 };
    }

    try {
      const dest = destinationAddress || user.walletAddress;
      if (!dest) {
        return { success: false, message: 'A destination address is required for withdrawals.', fee: 0, net: 0 };
      }
      const effectiveKey =
        idempotencyKey ||
        (typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `w-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`);
      const res = await withdrawFundsApi(
        user.id,
        {
          amount,
          mode: user.mode,
          destinationAddress: dest,
          password,
        },
        effectiveKey,
      );

      // Refetch fresh balance from /auth/me after success
      try {
        const fresh = await fetchMe();
        if (fresh) {
          setUser((prev) => ({
            ...prev,
            testBalance: fresh.testBalanceMinor ? fromMinor(fresh.testBalanceMinor) : prev.testBalance,
            liveBalance: fresh.liveBalanceMinor ? fromMinor(fresh.liveBalanceMinor) : prev.liveBalance,
            walletBalance: prev.mode === 'LIVE'
              ? (fresh.liveBalanceMinor ? fromMinor(fresh.liveBalanceMinor) : prev.liveBalance)
              : (fresh.testBalanceMinor ? fromMinor(fresh.testBalanceMinor) : prev.testBalance),
          }));
        }
      } catch (refetchErr) {
        console.warn('Failed to refetch balance after withdrawal:', refetchErr);
      }

      const serverFee = res.withdrawal?.feeMinor != null ? fromMinor(res.withdrawal.feeMinor) : (res.feeMinor != null ? fromMinor(res.feeMinor) : 0);
      const serverNet = res.withdrawal?.netMinor != null ? fromMinor(res.withdrawal.netMinor) : (res.netMinor != null ? fromMinor(res.netMinor) : amount);
      const serverStatus = res.withdrawal?.status || 'PENDING';
      const serverDest = res.withdrawal?.destinationAddress || dest;

      return {
        success: true,
        status: serverStatus,
        message: `Withdrawal submitted. Status: ${serverStatus} (Funds reserved in suspense).`,
        fee: serverFee,
        net: serverNet,
        destinationAddress: serverDest,
      };
    } catch (err: any) {
      return { success: false, message: err.message || 'Withdrawal failed.', fee: 0, net: 0 };
    }
  };

  const rotateWallet = async () => {
    try {
      const res = await rotateWalletApi();
      if (res.success && res.walletAddress) {
        setUser((prev) => ({
          ...prev,
          walletAddress: res.walletAddress,
          walletStatus: res.walletStatus || 'ACTIVE',
          isWalletUnrecoverable: false,
        }));
        return { success: true, walletAddress: res.walletAddress };
      }
      return { success: false, error: 'Rotation failed' };
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to rotate wallet' };
    }
  };

  const recordTrade = () => {
    const config = PLAN_CONFIGS[user.plan];
    if (config.dailyTradesLimit !== 'UNLIMITED' && user.tradesToday >= config.dailyTradesLimit) {
      return {
        allowed: false,
        message: `Daily trade limit reached (${config.dailyTradesLimit} trades/day on ${config.name}). Upgrade your plan to trade more.`,
      };
    }
    setUser(prev => ({ ...prev, tradesToday: prev.tradesToday + 1 }));
    return { allowed: true };
  };

  const connectWallet = async (address: string) => {
    if (!user.id) return { success: false, error: 'User not authenticated' };
    try {
      const res = await connectWalletApi(user.id, address);
      if (res.walletAddress) {
        setUser(prev => ({ ...prev, walletAddress: res.walletAddress }));
        return { success: true };
      }
      return { success: false, error: 'Could not connect wallet' };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  };

  const refreshUser = async () => {
    try {
      const meRes = await fetchMe();
      const me = meRes?.user || meRes;
      if (me && me.id) {
        const mode = (me.mode as OperatingMode) || 'TEST';
        const testBal = typeof me.testBalanceMinor === 'number'
          ? me.testBalanceMinor / 100
          : (typeof me.testBalance === 'number' ? me.testBalance : 10000.0);
        const liveBal = typeof me.liveBalanceMinor === 'number'
          ? me.liveBalanceMinor / 100
          : (typeof me.liveBalance === 'number' ? me.liveBalance : 0.0);
        const syncedUser: UserProfile = {
          id: me.id,
          name: me.name,
          email: me.email,
          role: (me.role as 'USER' | 'ADMIN') || 'USER',
          plan: (me.plan as PlanType) || 'FREE',
          mode,
          testBalance: testBal,
          liveBalance: liveBal,
          walletBalance: mode === 'LIVE' ? liveBal : testBal,
          tradesToday: me.tradesToday ?? 0,
          creatorEarnings: me.creatorEarnings ?? 0.0,
          monetizedAgentsCount: me.monetizedAgentsCount ?? 0,
          createdAt: me.createdAt,
          walletAddress: me.walletAddress,
        };
        setUser(syncedUser);
        persistUserState(syncedUser);
      }
    } catch {}
  };

  const planConfig = PLAN_CONFIGS[user.plan] || PLAN_CONFIGS.FREE;

  return (
    <AuthContext.Provider
      value={{
        isAuthenticated,
        isHydrating,
        user,
        planConfig,
        showSimulationModal,
        setShowSimulationModal,
        login,
        signupApi,
        loginApi,
        logout,
        setMode,
        setPlan,
        calculateWithdrawalFee,
        calculateTransactionFee,
        executeWithdrawal,
        recordTrade,
        resetTestBalance,
        fundModalOpen,
        setFundModalOpen,
        deployModalOpen,
        setDeployModalOpen,
        selectedAgentForDeployment,
        setSelectedAgentForDeployment,
        depositFunds,
        connectWallet,
        rotateWallet,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
