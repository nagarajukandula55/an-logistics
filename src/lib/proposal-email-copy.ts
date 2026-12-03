export const PROPOSAL_EMAIL_COPY = {
  PROPOSAL: {
    label: "Indicative proposal",
    heading: "Shipping proposal for your review",
    subject: "Indicative shipping proposal",
    body: "Please find our indicative rates below.\nPlease suggest a time for a call to discuss the routes and finalise the rates.",
  },
  FOLLOW_UP: {
    label: "Follow-up",
    heading: "Following up on your proposal",
    subject: "Follow-up on shipping proposal",
    body: "Following up on the rates shared below. Please let us know which routes and services you would like to discuss.",
  },
  TAT_UPDATE: {
    label: "TAT update",
    heading: "Delivery time update",
    subject: "Delivery time update",
    body: "Please see the available route delivery times below. Any pending route needs confirmation before a delivery commitment.",
  },
  DISCUSSION_REMINDER: {
    label: "Discussion reminder",
    heading: "Let us finalise your shipping plan",
    subject: "Discussion reminder for shipping rates",
    body: "Please suggest a convenient time to discuss the rates and routes shared below.",
  },
} as const;

export type ProposalEmailType = keyof typeof PROPOSAL_EMAIL_COPY;
