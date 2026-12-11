export function readFederationJsonCache(key, fallback = null) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function getFederationLadderOutcomeSnapshot() {
  return readFederationJsonCache("yh_federation_ladder_outcome_v1", {}) || {};
}

export function getFederationStrategicReadinessState() {
  const plazaSnapshot = readFederationJsonCache("yh_plaza_access_status_v1", {}) || {};
  const federationSnapshot = readFederationJsonCache("yh_federation_access_status_v1", {}) || {};
  const directorySnapshot = readFederationJsonCache("yhPlazaDirectoryStatusV1", {}) || {};
  const ladderOutcome = getFederationLadderOutcomeSnapshot();

  const plazaApproved =
    plazaSnapshot?.canEnterPlaza === true ||
    String(plazaSnapshot?.applicationStatus || "").trim().toLowerCase() === "approved";

  const federationStatus = String(
    federationSnapshot?.applicationStatus ||
    ladderOutcome?.status ||
    ""
  ).trim().toLowerCase();

  const federationApproved =
    federationSnapshot?.canEnterFederation === true ||
    federationStatus === "approved";

  const score = Number(directorySnapshot?.opportunityScore || ladderOutcome?.score || 0);
  const stage = String(directorySnapshot?.opportunityStage || "").trim();

  if (!plazaApproved) {
    return {
      score: 0,
      label: "Plaza First",
      connectLabel: "Locked",
      copy: "Federation candidacy starts after Plaza approval and signal-building inside Plaza.",
      connectReady: false
    };
  }

  if (!directorySnapshot || directorySnapshot.seeded !== true) {
    return {
      score: 0,
      label: "Seed Plaza Profile",
      connectLabel: "Locked",
      copy: "Seed your Plaza profile first so the Federation layer can evaluate your signal.",
      connectReady: false
    };
  }

  if (federationStatus === "rejected") {
    return {
      score: Number(ladderOutcome?.score || score || 0),
      label: "Review Rejected",
      connectLabel: "Locked",
      copyIsCustom: Boolean(ladderOutcome?.copy),
      copy: String(
        ladderOutcome?.copy ||
        "Your Federation application was not approved in this cycle. Build stronger Plaza outcomes, trust, and leverage before reapplying."
      ).trim(),
      connectReady: false
    };
  }

  if (federationStatus === "waitlisted") {
    return {
      score: Number(ladderOutcome?.score || score || 0),
      label: "Waitlisted",
      connectLabel: "Build More Signal",
      copyIsCustom: Boolean(ladderOutcome?.copy),
      copy: String(
        ladderOutcome?.copy ||
        "Your Federation application has been waitlisted. Strengthen your Plaza signal and strategic proof before the next review cycle."
      ).trim(),
      connectReady: false
    };
  }

  if (federationStatus === "shortlisted") {
    return {
      score: Number(ladderOutcome?.score || score || 0),
      label: "Shortlisted",
      connectLabel: "Near Final Review",
      copyIsCustom: Boolean(ladderOutcome?.copy),
      copy: String(
        ladderOutcome?.copy ||
        "Your Federation application has reached shortlist status. You are near final review, but access is not unlocked yet."
      ).trim(),
      connectReady: false
    };
  }

  if (federationStatus === "under review" || federationStatus === "screening") {
    return {
      score: Number(ladderOutcome?.score || score || 0),
      label: federationStatus === "screening" ? "In Screening" : "In Federation Review",
      connectLabel: "Locked",
      copyIsCustom: Boolean(ladderOutcome?.copy),
      copy: String(
        ladderOutcome?.copy ||
        "Your Federation application is currently in review. Admin is evaluating your candidacy against trust, leverage, and strategic value."
      ).trim(),
      connectReady: false
    };
  }

  if (federationApproved) {
    if (stage === "Ready for Strategic Escalation" || score >= 85) {
      return {
        score,
        label: "Inside Federation",
        connectLabel: "Ready",
        copy: "Your Plaza layer is strong enough for strategic routing and higher-trust Connect readiness.",
        connectReady: true
      };
    }

    if (stage === "Ready for Matching" || score >= 65) {
      return {
        score,
        label: "Inside Federation",
        connectLabel: "Ready",
        copy: "Your Plaza layer is strong enough for qualified Connect activity.",
        connectReady: true
      };
    }

    return {
      score,
      label: "Inside Federation",
      connectLabel: "Build More Signal",
      copy: "You are already inside Federation, but your Plaza layer still needs stronger signal for higher-trust Connect positioning.",
      connectReady: false
    };
  }

  if (stage === "Ready for Strategic Escalation" || score >= 85) {
    return {
      score,
      label: "Strategic Candidate",
      connectLabel: "Ready",
      copy: "Your Plaza opportunity score is strong enough to support serious Federation candidacy and high-trust Connect readiness.",
      connectReady: true
    };
  }

  if (stage === "Ready for Matching" || score >= 65) {
    return {
      score,
      label: "Ready for Review",
      connectLabel: "Ready",
      copy: "Your Plaza layer is strong enough for Federation review and qualified Connect readiness.",
      connectReady: true
    };
  }

  if (stage === "Active" || score >= 40) {
    return {
      score,
      label: "Emerging Candidate",
      connectLabel: "Build More Signal",
      copy: "Your Plaza layer is active, but it still needs stronger outcomes and trust before serious Federation candidacy.",
      connectReady: false
    };
  }

  return {
    score,
    label: "Weak Candidate",
    connectLabel: "Locked",
    copy: "Build a stronger Plaza opportunity score before pushing toward Federation candidacy.",
    connectReady: false
  };
}
