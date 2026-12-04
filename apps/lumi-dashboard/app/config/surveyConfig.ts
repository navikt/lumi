import type { FeedbackStats, SurveyType } from "~/types/api";

export interface SurveyFeatureConfig {
  /** Show free-text search filter */
  showTextFilter: boolean;
  /** Show low rating (1-2) quick filter */
  showRatingFilter: boolean;
  /** Show device type toggle (desktop/mobile) */
  showDeviceFilter: boolean;
  /** Show tags multi-select filter */
  showTagsFilter: boolean;
}

/**
 * Survey-type specific feature configurations.
 * Controls which filters and UI elements are shown for each survey type.
 */
export const SURVEY_CONFIG: Record<
  SurveyType | "default",
  SurveyFeatureConfig
> = {
  topTasks: {
    showTextFilter: false, // Top tasks uses structured choice data, not free text
    showRatingFilter: false, // Uses success/partial/fail instead of 1-5 stars
    showDeviceFilter: true,
    showTagsFilter: true,
  },
  rating: {
    showTextFilter: true,
    showRatingFilter: true,
    showDeviceFilter: true,
    showTagsFilter: true,
  },
  discovery: {
    showTextFilter: true, // Has open-ended text responses
    showRatingFilter: false, // Uses success/partial/fail, not star ratings
    showDeviceFilter: true,
    showTagsFilter: true,
  },
  taskPriority: {
    showTextFilter: false, // Vote-based survey, no text to search
    showRatingFilter: false, // No rating, just vote counts
    showDeviceFilter: true,
    showTagsFilter: true,
  },
  custom: {
    showTextFilter: true,
    showRatingFilter: true,
    showDeviceFilter: true,
    showTagsFilter: true,
  },
  default: {
    showTextFilter: true,
    showRatingFilter: true,
    showDeviceFilter: true,
    showTagsFilter: true,
  },
};

export function getSurveyFeatures({
  surveyId,
  stats,
  hasTags,
  query,
  lowRating,
}: {
  surveyId?: string;
  stats?: Pick<FeedbackStats, "surveyType" | "countWithText" | "averageRating">;
  hasTags: boolean;
  query?: string;
  lowRating?: string;
}): SurveyFeatureConfig {
  if (surveyId || !stats) {
    return (
      SURVEY_CONFIG[stats?.surveyType ?? "default"] ?? SURVEY_CONFIG.default
    );
  }
  // With all surveys selected, surveyType only describes the newest response.
  return {
    ...SURVEY_CONFIG.default,
    showTextFilter: Boolean(query) || hasTags || stats.countWithText > 0,
    showRatingFilter: lowRating === "true" || stats.averageRating != null,
  };
}
