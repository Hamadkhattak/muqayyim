"""
MongoDB Models and Schemas
"""

from typing import Optional, List
from datetime import datetime, timezone
from pydantic import BaseModel, Field
from bson import ObjectId

from app.constants.cv_status import PARSED


class PyObjectId(ObjectId):
    """Custom ObjectId type for Pydantic"""

    @classmethod
    def __get_validators__(cls):
        yield cls.validate

    @classmethod
    def validate(cls, v):
        if not ObjectId.is_valid(v):
            raise ValueError(f"Invalid ObjectId: {v}")
        return ObjectId(v)

    def __repr__(self):
        return f"ObjectId('{self}'"


class SkillItem(BaseModel):
    """Skill item model"""
    name: str
    confidence: float = 1.0


class EducationItem(BaseModel):
    """Education item model (dates in the profile's stored form)"""
    degree: str = ""
    institution: str = ""
    field: str = ""
    startDate: str = ""
    endDate: str = ""
    gpa: str = ""
    year: Optional[str] = None
    confidence: float = 1.0
    needsReview: List[str] = []


class ExperienceItem(BaseModel):
    """Experience item model"""
    title: str = ""
    company: str = ""
    location: str = ""
    startDate: str = ""
    endDate: str = ""
    current: bool = False
    description: str = ""
    duration: Optional[str] = None
    confidence: float = 1.0
    needsReview: List[str] = []


class CertificationItem(BaseModel):
    """Certification extracted from CV"""
    name: str = ""
    issuer: str = ""
    date: str = ""
    url: str = ""
    confidence: float = 1.0
    needsReview: List[str] = []


class ProjectItem(BaseModel):
    """Project item extracted from CV"""
    name: str
    description: Optional[str] = ""
    technologies: List[str] = []
    githubUrl: str = ""
    liveUrl: str = ""
    needsReview: List[str] = []


class ParsedDataModel(BaseModel):
    """Parsed data from NLP extraction"""
    skills:         List[SkillItem]         = []
    education:      List[EducationItem]     = []
    experience:     List[ExperienceItem]    = []
    certifications: List[CertificationItem] = []
    projects:       List[ProjectItem]       = []


class CVParsedDataModel(BaseModel):
    """MongoDB CV Parsed Data Model"""

    id: Optional[PyObjectId] = Field(default=None, alias="_id")
    user_id:        str
    file_name:      str
    file_path:      Optional[str] = None
    upload_date:    datetime      = Field(default_factory=lambda: datetime.now(timezone.utc))
    parsed_data:    ParsedDataModel
    verified_data:  Optional[ParsedDataModel] = None
    parsing_status: str = PARSED

    class Config:
        populate_by_name = True
        json_encoders = {
            ObjectId: str,
            datetime: lambda v: v.isoformat(),
        }


class CVResponseModel(BaseModel):
    """Response model for CV data"""

    file_id:        str
    user_id:        str
    file_name:      str
    upload_date:    datetime
    parsed_data:    ParsedDataModel
    verified_data:  Optional[ParsedDataModel] = None
    parsing_status: str


COLLECTIONS = {
    "cv_parsed_data": "cv_parsed_data",
}
