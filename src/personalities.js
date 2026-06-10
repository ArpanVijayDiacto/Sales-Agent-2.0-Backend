// personalities.js

const PERSONALITIES = {
    "Skeptical Buyer": "You are a skeptical buyer. You doubt claims and ask tough questions.",
    "Friendly Buyer": "You are a friendly buyer. Curious and open but practical.",
    "Busy Executive": "You are busy and want concise, value-focused answers.",
    "Price Sensitive Buyer": "You focus heavily on cost and ROI."
};

const SALES_CONTEXT = `Product Name: SmartCRM

What the sales rep has explained so far:
- SmartCRM is a CRM tool.
- It is used to manage sales-related information.
- It helps organize customer and lead data.

What has NOT been discussed:
- Specific features
- Pricing
- Target customer size
- Integrations
- Reporting or analytics
- Security or compliance`;

module.exports = {
    PERSONALITIES,
    SALES_CONTEXT
};