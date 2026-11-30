export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  }
}

export interface Game {
  id: string;
  cat: string;
  title: { en: string; uk: string };
  desc?: { en: string; uk: string };
  url: string;
  icon?: string;
  comingSoon?: boolean;
  orientation?: 'portrait' | 'landscape';
}

export interface Claim {
  id?: string;
  code: string;
  venueId: string;
  rewardType: string;
  gameTitle: string;
  score: number;
  tier: number;
  timestamp: any;
  expiresAt: number;
  venue?: string;
  uid: string;
  nickname?: string;
  redeemed?: boolean;
  redeemedAt?: any;
}

export interface PlayerStats {
  totalGamesPlayed: number;
  hasTop3: boolean;
  checkins: number;
  recruits: number;
  marshrutkaHighScore: number;
  droneHighScore: number;
  triviaPercent: number;
  lighthouseHighScore: number;
  shooterHighScore: number;
  streak: number;
  allVenuesUnlocked: boolean;
  beatHighScoreBy50: boolean;
  beatHighScoreBy100: boolean;
  highScoreGames: number;
  uniqueGamesPlayed: number;
  totalScoreSum: number;
  activeDays: number;
  dailyCheckinCount: number;
}

export interface TournamentWinner {
  uid: string;
  nickname: string;
  avatar: string;
  score: number;
  rank: number;
  claimCode: string;
  claimExpiresAt: number;
  claimed: boolean;
}

export interface VenueTournament {
  id: string;
  venueId: string;
  venueName: string;
  gameId: string;
  prize: string;
  topWinners: number;
  startedAt: any;
  expiresAt: any;
  status: 'active' | 'ended';
  resolved: boolean;
  winners?: TournamentWinner[];
}

export interface InventoryItem {
  purchasedAt: any;
  paidCost: number;
}

// Pre-sell-feature documents stored owned items as a bare `true`. Those records
// are still in Firestore, so the type has to admit them. Reading `paidCost`
// straight off an entry is a bug; use `normalizeInventoryItem` instead.
export type LegacyInventoryItem = true;
export type InventoryEntry = InventoryItem | LegacyInventoryItem;

export interface Inventory {
  [gameId: string]: Record<string, InventoryEntry>;
}

export interface NotificationPreferences {
  droneAlerts: boolean;
  gameReminders: boolean;
  venueSpecials: boolean;
  tournamentLaunches: boolean;
  fcmToken?: string;
  fcmTokenUpdatedAt?: number;
  webPushSubscription?: PushSubscriptionJSON;
}
