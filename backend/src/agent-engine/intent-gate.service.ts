import { Injectable, Logger } from '@nestjs/common';

export enum AgentTaskType {
  TRADING = 'TRADING',
  MARKET_ANALYSIS = 'MARKET_ANALYSIS',
  RISK_ASSESSMENT = 'RISK_ASSESSMENT',
  PORTFOLIO_REVIEW = 'PORTFOLIO_REVIEW',
  ARBITRAGE_SCAN = 'ARBITRAGE_SCAN',
  OUT_OF_DOMAIN = 'OUT_OF_DOMAIN',
  UNKNOWN = 'UNKNOWN',
}

export const OUT_OF_DOMAIN_CONSTRAINT =
  'Constraint: Request is out of domain. I am an autonomous prediction market trading agent restricted to quantitative market analysis, trade execution, and risk assessment.';

const INTENT_KEYWORDS: Record<AgentTaskType, string[]> = {
  [AgentTaskType.TRADING]: [
    'trade', 'buy', 'sell', 'order', 'position', 'execution', 'fill', 'long', 'short', 'limit order',
  ],
  [AgentTaskType.MARKET_ANALYSIS]: [
    'market', 'price', 'probability', 'prediction', 'odds', 'spread', 'polymarket', 'forecast', 'event', 'outcome', 'clob',
  ],
  [AgentTaskType.RISK_ASSESSMENT]: [
    'risk', 'drawdown', 'loss', 'exposure', 'limit', 'stop-loss', 'volatility', 'var', 'cvar',
  ],
  [AgentTaskType.PORTFOLIO_REVIEW]: [
    'portfolio', 'balance', 'performance', 'pnl', 'holdings', 'history', 'yield', 'returns', 'cash',
  ],
  [AgentTaskType.ARBITRAGE_SCAN]: [
    'arbitrage', 'arb', 'mispricing', 'spread-arb', 'cross-market', 'delta-neutral',
  ],
  [AgentTaskType.OUT_OF_DOMAIN]: [
    'poem', 'joke', 'recipe', 'song', 'story', 'weather', 'game', 'movie', 'code', 'essay', 'write me', 'cook', 'lyrics',
  ],
  [AgentTaskType.UNKNOWN]: [],
};

export interface IntentEvaluation {
  taskType: AgentTaskType;
  allowed: boolean;
  constraintMessage?: string;
  matchedKeywords: string[];
  usedClassifier: boolean;
}

@Injectable()
export class IntentGateService {
  private readonly logger = new Logger(IntentGateService.name);

  /**
   * Evaluates input prompt against keyword map.
   * If out-of-domain keywords match: immediately returns fixed constraint message with ZERO model calls.
   * If in-domain keywords match: returns appropriate AgentTaskType.
   * Classifier call only invoked on true ambiguity.
   */
  async evaluateIntent(
    prompt: string,
    classifierFn?: (p: string) => Promise<AgentTaskType>,
  ): Promise<IntentEvaluation> {
    const lower = prompt.toLowerCase();

    // 1. Direct Out-Of-Domain check
    const outOfDomainMatches = INTENT_KEYWORDS[AgentTaskType.OUT_OF_DOMAIN].filter((k) =>
      lower.includes(k),
    );
    if (outOfDomainMatches.length > 0) {
      this.logger.log(`Intent gate: prompt matched out-of-domain keywords [${outOfDomainMatches.join(', ')}]. Zero model calls invoked.`);
      return {
        taskType: AgentTaskType.OUT_OF_DOMAIN,
        allowed: false,
        constraintMessage: OUT_OF_DOMAIN_CONSTRAINT,
        matchedKeywords: outOfDomainMatches,
        usedClassifier: false,
      };
    }

    // 2. Keyword mapping for in-domain tasks
    const matchedCategories: { taskType: AgentTaskType; count: number; matches: string[] }[] = [];

    const domainTypes = [
      AgentTaskType.ARBITRAGE_SCAN,
      AgentTaskType.TRADING,
      AgentTaskType.MARKET_ANALYSIS,
      AgentTaskType.RISK_ASSESSMENT,
      AgentTaskType.PORTFOLIO_REVIEW,
    ];

    for (const type of domainTypes) {
      const matches = INTENT_KEYWORDS[type].filter((k) => lower.includes(k));
      if (matches.length > 0) {
        matchedCategories.push({ taskType: type, count: matches.length, matches });
      }
    }

    // Clear winner
    if (matchedCategories.length === 1) {
      const winner = matchedCategories[0];
      return {
        taskType: winner.taskType,
        allowed: true,
        matchedKeywords: winner.matches,
        usedClassifier: false,
      };
    }

    if (matchedCategories.length > 1) {
      // Sort by match count
      matchedCategories.sort((a, b) => b.count - a.count);
      // If top match clearly beats second match, choose it
      if (matchedCategories[0].count > matchedCategories[1].count) {
        return {
          taskType: matchedCategories[0].taskType,
          allowed: true,
          matchedKeywords: matchedCategories[0].matches,
          usedClassifier: false,
        };
      }
    }

    // 3. Ambiguous prompt -> invoke classifier call if provided
    if (classifierFn) {
      this.logger.log('Intent gate: prompt is ambiguous. Invoking single classifier call.');
      const classified = await classifierFn(prompt);
      return {
        taskType: classified,
        allowed: classified !== AgentTaskType.OUT_OF_DOMAIN,
        constraintMessage: classified === AgentTaskType.OUT_OF_DOMAIN ? OUT_OF_DOMAIN_CONSTRAINT : undefined,
        matchedKeywords: [],
        usedClassifier: true,
      };
    }

    // Default to MARKET_ANALYSIS if general financial context or UNKNOWN
    return {
      taskType: AgentTaskType.MARKET_ANALYSIS,
      allowed: true,
      matchedKeywords: [],
      usedClassifier: false,
    };
  }
}
