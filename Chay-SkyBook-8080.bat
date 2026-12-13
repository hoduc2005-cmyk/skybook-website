@echo off
title SkyBook Backend - Cong 8080
set "ROOT=%~dp0"
start "" "%ROOT%index.html"
cd /d "%ROOT%backend-springboot"
for %%f in (target\*.jar) do (
    echo Dang khoi dong %%f ...
    java -jar "%%f" --spring.config.additional-location="file:./src/main/resources/application.properties"
    goto :done
)
mvn spring-boot:run
:done
pause