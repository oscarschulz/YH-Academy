const clean = (value = '') => String(value ?? '').trim()

// App-owned validation messages. No data or submit side effects.
export function validateFederationApplication(form) {
  if (
    !clean(
      form.fullName,
    ) ||
    !clean(
      form.email,
    ) ||
    !clean(
      form.country,
    ) ||
    !clean(
      form.city,
    ) ||
    !clean(
      form.primaryCategory,
    ) ||
    !form.roles.length ||
    !clean(
      form.level,
    )
  ) {
    return 'Please complete all required Federation application fields.'
  }

  if (
    !clean(
      form.lookingFor,
    )
  ) {
    return 'Explain what you are looking for inside the Federation.'
  }

  if (
    !clean(
      form.canOffer,
    )
  ) {
    return 'Explain what you can offer the Federation network.'
  }

  if (
    !form.openTo.length
  ) {
    return 'Select at least one Federation opportunity you are open to.'
  }

  if (
    !clean(
      form.opportunityInsight,
    )
  ) {
    return 'Add your major opportunity insight.'
  }

  if (
    !clean(
      form.tenKPlan,
    )
  ) {
    return 'Explain what you would build with access to 10,000 high-value people.'
  }

  if (
    !form.declaration
  ) {
    return 'Confirm the Federation application declaration first.'
  }

  return ''
}
