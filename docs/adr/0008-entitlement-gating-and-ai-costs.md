# Feature access via entitlement, AI costs under server control

Every feature checks the `pro` entitlement (RevenueCat) rather than "does the user have a subscription", so any feature can be made paid or free without a release. All AI features are Pro only (except the 5 Trial Imports). OpenRouter model choice, Quotas, fair-use limits and the monthly AI Budget live in server config; the cost of every AI request is recorded in the database.
