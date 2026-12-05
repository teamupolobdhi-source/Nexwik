'use server'

import { randomUUID } from 'node:crypto'
import { v2 as cloudinary } from 'cloudinary'
import { redirect } from 'next/navigation'
import { type ApplicationFormState } from '@/lib/application-state'
import { getApplicationsCollection } from '@/lib/db'
import {
  type BasicInformation,
  type BusinessDetails,
  type CompanyInformation,
  type DirectorInformation,
  type FieldErrors,
  type KycDocuments,
  type SecurityCompliance,
  UPLOAD_DOCUMENT_LABELS,
  isUploadDocumentKey,
  readBasicInformation,
  readBusinessDetails,
  readCompanyInformation,
  readDirectorInformation,
  readKycDocuments,
  readSecurityCompliance,
  readText,
  validateBasicInformation,
  validateBusinessDetails,
  validateCompanyInformation,
  validateDirectorInformation,
  validateKycDocuments,
  validateSecurityCompliance,
  validateUploadFile,
} from '@/lib/onboarding'

const APPLICATION_ID_PATTERN = /^TXR\d{11}$/
const GENERIC_ERROR_MESSAGE = 'Something went wrong. Please try again.'
const NOT_FOUND_MESSAGE = 'Your application could not be found.'
const INCOMPLETE_MESSAGE = 'Complete every required field before continuing.'
const STEP_UNAVAILABLE_MESSAGE = 'This step is no longer available. Refresh the page to continue.'
const UPLOAD_FAILED_MESSAGE = 'We could not upload that file. Please try again.'

type StepField =
  | 'basic_information'
  | 'company_information'
  | 'director_information'
  | 'security_compliance'
  | 'business_details'
  | 'kyc_documents'

type StepDefinition<T extends object> = {
  field: StepField
  fromStep: number
  read: (formData: FormData, applicationId: string) => T
  validate: (values: T) => FieldErrors<T>
}

export type DocumentUploadState =
  | { status: 'success'; pathname: string; fileName: string }
  | { status: 'error'; message: string }

const BASIC_INFORMATION_STEP: StepDefinition<BasicInformation> = {
  field: 'basic_information',
  fromStep: 3,
  read: readBasicInformation,
  validate: validateBasicInformation,
}

const COMPANY_INFORMATION_STEP: StepDefinition<CompanyInformation> = {
  field: 'company_information',
  fromStep: 4,
  read: readCompanyInformation,
  validate: validateCompanyInformation,
}

const DIRECTOR_INFORMATION_STEP: StepDefinition<DirectorInformation> = {
  field: 'director_information',
  fromStep: 5,
  read: readDirectorInformation,
  validate: validateDirectorInformation,
}

const SECURITY_COMPLIANCE_STEP: StepDefinition<SecurityCompliance> = {
  field: 'security_compliance',
  fromStep: 6,
  read: readSecurityCompliance,
  validate: validateSecurityCompliance,
}

const BUSINESS_DETAILS_STEP: StepDefinition<BusinessDetails> = {
  field: 'business_details',
  fromStep: 7,
  read: readBusinessDetails,
  validate: validateBusinessDetails,
}

const KYC_DOCUMENTS_STEP: StepDefinition<KycDocuments> = {
  field: 'kyc_documents',
  fromStep: 8,
  read: readKycDocuments,
  validate: validateKycDocuments,
}

function error(message: string): ApplicationFormState {
  return { status: 'error', message }
}

function uploadFailure(message: string): DocumentUploadState {
  return { status: 'error', message }
}

function readApplicationId(formData: FormData) {
  const applicationId = readText(formData, 'applicationId').toUpperCase()
  return APPLICATION_ID_PATTERN.test(applicationId) ? applicationId : null
}

function sanitizeFileName(fileName: string) {
  return fileName.replace(/[^a-zA-Z0-9._-]/g, '-').slice(-100)
}

async function uploadToCloudinary(file: File, applicationId: string, documentKey: string) {
  if (!process.env.CLOUDINARY_URL) {
    throw new Error('CLOUDINARY_URL is not configured.')
  }

  const fileBuffer = Buffer.from(await file.arrayBuffer())
  const publicId = `${documentKey}-${randomUUID()}-${sanitizeFileName(file.name)}`

  return new Promise<{ public_id: string }>((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder: `onboarding/${applicationId}`,
        public_id: publicId,
        resource_type: 'auto',
        type: 'authenticated',
        overwrite: false,
      },
      (uploadError, result) => {
        if (uploadError) {
          reject(uploadError)
          return
        }

        if (!result) {
          reject(new Error('Cloudinary returned no upload result.'))
          return
        }

        resolve({ public_id: result.public_id })
      },
    )

    uploadStream.end(fileBuffer)
  })
}

async function saveStep<T extends object>(applicationId: string, step: StepDefinition<T>, values: T) {
  const result = await (await getApplicationsCollection()).updateOne(
    {
      application_id: applicationId,
      email_verified_at: { $ne: null },
      current_step: step.fromStep,
    },
    {
      $set: {
        [step.field]: values,
        current_step: step.fromStep + 1,
      },
    },
  )

  return result.matchedCount > 0
}

async function submitStep<T extends object>(
  formData: FormData,
  step: StepDefinition<T>,
): Promise<ApplicationFormState> {
  const applicationId = readApplicationId(formData)

  if (!applicationId) {
    return error(NOT_FOUND_MESSAGE)
  }

  const values = step.read(formData, applicationId)

  if (Object.keys(step.validate(values)).length > 0) {
    return error(INCOMPLETE_MESSAGE)
  }

  let saved: boolean

  try {
    saved = await saveStep(applicationId, step, values)
  } catch (caughtError) {
    console.error(`Failed to save ${step.field}`, caughtError)
    return error(GENERIC_ERROR_MESSAGE)
  }

  if (!saved) {
    return error(STEP_UNAVAILABLE_MESSAGE)
  }

  redirect(`/application/${applicationId}`)
}

export async function saveBasicInformation(
  _previousState: ApplicationFormState,
  formData: FormData,
): Promise<ApplicationFormState> {
  return submitStep(formData, BASIC_INFORMATION_STEP)
}

export async function saveCompanyInformation(
  _previousState: ApplicationFormState,
  formData: FormData,
): Promise<ApplicationFormState> {
  return submitStep(formData, COMPANY_INFORMATION_STEP)
}

export async function saveDirectorInformation(
  _previousState: ApplicationFormState,
  formData: FormData,
): Promise<ApplicationFormState> {
  return submitStep(formData, DIRECTOR_INFORMATION_STEP)
}

export async function saveSecurityCompliance(
  _previousState: ApplicationFormState,
  formData: FormData,
): Promise<ApplicationFormState> {
  return submitStep(formData, SECURITY_COMPLIANCE_STEP)
}

export async function saveBusinessDetails(
  _previousState: ApplicationFormState,
  formData: FormData,
): Promise<ApplicationFormState> {
  return submitStep(formData, BUSINESS_DETAILS_STEP)
}

export async function saveKycDocuments(
  _previousState: ApplicationFormState,
  formData: FormData,
): Promise<ApplicationFormState> {
  return submitStep(formData, KYC_DOCUMENTS_STEP)
}

export async function returnToAccountPreference(formData: FormData): Promise<void> {
  const applicationId = readApplicationId(formData)

  if (!applicationId) {
    return
  }

  try {
    await (await getApplicationsCollection()).updateOne(
      {
        application_id: applicationId,
        email_verified_at: { $ne: null },
      },
      { $set: { current_step: 2 } },
    )
  } catch (caughtError) {
    console.error('Failed to return to account preference', caughtError)
    return
  }

  redirect(`/application/${applicationId}`)
}

export async function skipBasicInformation(formData: FormData): Promise<void> {
  const applicationId = readApplicationId(formData)

  if (!applicationId) {
    return
  }

  try {
    await (await getApplicationsCollection()).updateOne(
      {
        application_id: applicationId,
        email_verified_at: { $ne: null },
      },
      { $max: { current_step: BASIC_INFORMATION_STEP.fromStep + 1 } },
    )
  } catch (caughtError) {
    console.error('Failed to skip basic information', caughtError)
    return
  }

  redirect(`/application/${applicationId}`)
}

export async function uploadOnboardingDocument(formData: FormData): Promise<DocumentUploadState> {
  const applicationId = readApplicationId(formData)
  const documentKey = readText(formData, 'documentKey')
  const file = formData.get('document')

  if (!applicationId) {
    return uploadFailure(NOT_FOUND_MESSAGE)
  }

  if (!isUploadDocumentKey(documentKey)) {
    return uploadFailure('Unknown document type.')
  }

  if (!(file instanceof File)) {
    return uploadFailure('Choose a file to upload.')
  }

  const problem = validateUploadFile(file)

  if (problem) {
    return uploadFailure(problem)
  }

  try {
    const verifiedApplications = await (await getApplicationsCollection()).countDocuments(
      { application_id: applicationId, email_verified_at: { $ne: null } },
      { limit: 1 },
    )

    if (verifiedApplications === 0) {
      return uploadFailure(NOT_FOUND_MESSAGE)
    }

    const asset = await uploadToCloudinary(file, applicationId, documentKey)

    return { status: 'success', pathname: asset.public_id, fileName: file.name }
  } catch (caughtError) {
    console.error(`Failed to upload ${UPLOAD_DOCUMENT_LABELS[documentKey]}`, caughtError)
    return uploadFailure(UPLOAD_FAILED_MESSAGE)
  }
}
